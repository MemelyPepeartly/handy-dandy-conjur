import { CONSTANTS } from "../constants";

const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth";
const OPENROUTER_EXCHANGE_URL = "https://openrouter.ai/api/v1/auth/keys";
const OAUTH_TIMEOUT_MS = 3 * 60 * 1000;
const OAUTH_POLL_MS = 250;
const BROWSER_RESULT_STORAGE_KEY = `${CONSTANTS.MODULE_ID}:openrouter-oauth-result`;
const LEGACY_BROWSER_RESULT_STORAGE_KEY = "handy-dandy:openrouter-oauth-result";
const BROWSER_PENDING_STATE_STORAGE_KEY =
  CONSTANTS.MODULE_ID + ":openrouter-oauth-pending-state";
const BROWSER_CALLBACK_QUERY_PARAM =
  CONSTANTS.MODULE_ID.replaceAll("-", "_") + "_openrouter_oauth_callback";
const BROWSER_CALLBACK_MESSAGE_TYPE =
  CONSTANTS.MODULE_ID + ":openrouter-oauth-callback";
const BROWSER_CALLBACK_CHANNEL_NAME =
  CONSTANTS.MODULE_ID + ":openrouter-oauth-channel";
const OAUTH_RESULT_QUERY_PARAMETERS = [
  "code",
  "state",
  "error",
  "error_description",
] as const;
const DESKTOP_CALLBACK_BIND_HOST = "localhost";
const DESKTOP_CALLBACK_PUBLIC_HOST = "localhost";
const DESKTOP_CALLBACK_PRIMARY_PATH = "/";
const DESKTOP_CALLBACK_LEGACY_PATH = "/handy-dandy-openrouter-callback";
const DESKTOP_LAUNCH_QUERY_PARAM = `${CONSTANTS.MODULE_ID.replaceAll("-", "_")}_openrouter_launch`;

type ConnectMode = "auto" | "browser" | "desktop";

interface OAuthCallbackPayload {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

interface OpenRouterAuthorizationRequest {
  authUrl: string;
  state: string;
  codeVerifier: string;
}

interface OpenRouterKeyExchangeResponse {
  key?: unknown;
  error?: unknown;
  message?: unknown;
}

interface ConnectWithOpenRouterOptions {
  mode: ConnectMode;
}

interface BrowserOAuthCallbackMessage {
  type: string;
  payload: OAuthCallbackPayload;
}

interface DesktopCallbackServer {
  callbackUrl: string;
  launcherUrl: string;
  setAuthorizationUrl: (authUrl: string) => void;
  getPayload: () => OAuthCallbackPayload | null;
  close: () => void;
}

function encodeBase64Url(data: Uint8Array): string {
  let binary = "";
  for (const byte of data) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return encodeBase64Url(bytes);
}

async function createS256CodeChallenge(codeVerifier: string): Promise<string> {
  if (!crypto.subtle) {
    throw new Error("OpenRouter OAuth requires Web Crypto support for S256 PKCE.");
  }

  const verifierBytes = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest("SHA-256", verifierBytes);
  return encodeBase64Url(new Uint8Array(digest));
}

function parseErrorMessage(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const candidate = payload as OpenRouterKeyExchangeResponse;
  if (typeof candidate.error === "string" && candidate.error.trim().length > 0) {
    return candidate.error.trim();
  }

  if (typeof candidate.message === "string" && candidate.message.trim().length > 0) {
    return candidate.message.trim();
  }

  return null;
}

function normalizeCallbackPayload(payload: unknown): OAuthCallbackPayload | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const candidate = payload as Partial<OAuthCallbackPayload>;
  return {
    code: typeof candidate.code === "string" ? candidate.code : undefined,
    state: typeof candidate.state === "string" ? candidate.state : undefined,
    error: typeof candidate.error === "string" ? candidate.error : undefined,
    errorDescription: typeof candidate.errorDescription === "string" ? candidate.errorDescription : undefined,
  };
}

function normalizeBrowserCallbackMessage(value: unknown): OAuthCallbackPayload | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const message = value as Partial<BrowserOAuthCallbackMessage>;
  if (message.type !== BROWSER_CALLBACK_MESSAGE_TYPE) {
    return null;
  }

  return normalizeCallbackPayload(message.payload);
}

function readPendingBrowserState(): string | null {
  try {
    const state = window.localStorage.getItem(BROWSER_PENDING_STATE_STORAGE_KEY)?.trim();
    return state || null;
  } catch {
    return null;
  }
}

function writePendingBrowserState(state: string): void {
  try {
    window.localStorage.setItem(BROWSER_PENDING_STATE_STORAGE_KEY, state);
  } catch {
    // The callback marker remains available when storage is blocked.
  }
}

function clearPendingBrowserState(): void {
  try {
    window.localStorage.removeItem(BROWSER_PENDING_STATE_STORAGE_KEY);
  } catch {
    // no-op
  }
}

function writeBrowserPayload(payload: OAuthCallbackPayload): void {
  try {
    const encodedPayload = JSON.stringify(payload);
    window.localStorage.setItem(BROWSER_RESULT_STORAGE_KEY, encodedPayload);
    window.localStorage.setItem(LEGACY_BROWSER_RESULT_STORAGE_KEY, encodedPayload);
  } catch {
    // BroadcastChannel or postMessage may still deliver the result.
  }
}

function publishBrowserPayload(payload: OAuthCallbackPayload): void {
  writeBrowserPayload(payload);

  const message: BrowserOAuthCallbackMessage = {
    type: BROWSER_CALLBACK_MESSAGE_TYPE,
    payload,
  };

  if (typeof BroadcastChannel === "function") {
    try {
      const channel = new BroadcastChannel(BROWSER_CALLBACK_CHANNEL_NAME);
      channel.postMessage(message);
      window.setTimeout(() => channel.close(), 50);
    } catch {
      // localStorage remains the primary handoff.
    }
  }

  try {
    if (window.opener && window.opener !== window) {
      window.opener.postMessage(message, window.location.origin);
    }
  } catch {
    // The auth tab normally uses noopener; this is only a compatibility path.
  }
}

function callbackPayloadFromUrl(url: URL): OAuthCallbackPayload {
  return {
    code: url.searchParams.get("code") ?? undefined,
    state: url.searchParams.get("state") ?? undefined,
    error: url.searchParams.get("error") ?? undefined,
    errorDescription: url.searchParams.get("error_description") ?? undefined,
  };
}

export function captureOpenRouterBrowserOAuthCallback(): boolean {
  let callbackUrl: URL;
  try {
    callbackUrl = new URL(window.location.href);
  } catch {
    return false;
  }

  const returnedState = callbackUrl.searchParams.get("state");
  const pendingState = readPendingBrowserState();
  const hasCallbackMarker =
    callbackUrl.searchParams.get(BROWSER_CALLBACK_QUERY_PARAM) === "1";
  const matchesPendingState =
    Boolean(returnedState) && returnedState === pendingState;

  if (!hasCallbackMarker && !matchesPendingState) {
    return false;
  }

  const payload = callbackPayloadFromUrl(callbackUrl);
  if (!payload.code && !payload.error) {
    return false;
  }

  publishBrowserPayload(payload);

  callbackUrl.searchParams.delete(BROWSER_CALLBACK_QUERY_PARAM);
  for (const parameter of OAUTH_RESULT_QUERY_PARAMETERS) {
    callbackUrl.searchParams.delete(parameter);
  }

  try {
    const cleanLocation =
      callbackUrl.pathname + callbackUrl.search + callbackUrl.hash;
    window.history.replaceState(window.history.state, document.title, cleanLocation);
  } catch {
    // The callback has already been handed off even if URL cleanup is blocked.
  }

  window.setTimeout(() => {
    try {
      window.close();
    } catch {
      // no-op
    }
  }, 150);

  return true;
}

function readBrowserPayload(): OAuthCallbackPayload | null {
  try {
    const raw =
      window.localStorage.getItem(BROWSER_RESULT_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_BROWSER_RESULT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return normalizeCallbackPayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

function clearBrowserPayload(): void {
  try {
    window.localStorage.removeItem(BROWSER_RESULT_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_BROWSER_RESULT_STORAGE_KEY);
  } catch {
    // no-op
  }
}

function extractAuthorizationCode(payload: OAuthCallbackPayload, expectedState: string): string {
  if (payload.state !== expectedState) {
    throw new Error("OpenRouter login returned an invalid OAuth state.");
  }

  if (typeof payload.error === "string" && payload.error.trim().length > 0) {
    const details = typeof payload.errorDescription === "string" && payload.errorDescription.trim().length > 0
      ? `: ${payload.errorDescription.trim()}`
      : "";
    throw new Error(`OpenRouter OAuth error "${payload.error.trim()}"${details}`);
  }

  if (typeof payload.code !== "string" || payload.code.trim().length === 0) {
    throw new Error("OpenRouter login did not return an authorization code.");
  }

  return payload.code.trim();
}

function buildBrowserCallbackUrl(): string {
  const callbackUrl = new URL(window.location.href);
  callbackUrl.hash = "";
  callbackUrl.searchParams.delete(BROWSER_CALLBACK_QUERY_PARAM);
  for (const parameter of OAUTH_RESULT_QUERY_PARAMETERS) {
    callbackUrl.searchParams.delete(parameter);
  }
  callbackUrl.searchParams.set(BROWSER_CALLBACK_QUERY_PARAM, "1");
  return callbackUrl.toString();
}

function isValidOpenRouterOAuthUrl(url: URL): boolean {
  if (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return true;
  }

  return url.protocol === "https:";
}

function assertBrowserOAuthUrlCompatibility(callbackUrl: string): void {
  const callback = new URL(callbackUrl);

  if (isValidOpenRouterOAuthUrl(callback)) {
    return;
  }

  throw new Error(
    "OpenRouter browser OAuth requires an HTTPS callback or a localhost callback. " +
      "Open Foundry over HTTPS, use Foundry desktop, or enter a manual API key.",
  );
}

async function createAuthorizationRequest(callbackUrl: string): Promise<OpenRouterAuthorizationRequest> {
  const codeVerifier = randomBase64Url(64);
  const state = randomBase64Url(24);
  const codeChallenge = await createS256CodeChallenge(codeVerifier);

  const authUrl = new URL(OPENROUTER_AUTH_URL);
  authUrl.searchParams.set("callback_url", callbackUrl);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("state", state);

  return {
    authUrl: authUrl.toString(),
    state,
    codeVerifier,
  };
}

function hasDesktopOAuthRuntime(): boolean {
  const runtime = globalThis as typeof globalThis & {
    require?: (moduleName: string) => unknown;
  };

  const requireFn = runtime.require;
  if (typeof requireFn !== "function") {
    return false;
  }

  try {
    const http = requireFn("http") as {
      createServer?: unknown;
    };
    return typeof http.createServer === "function";
  } catch {
    return false;
  }
}

function getServerErrorMessage(error: unknown): string {
  const candidate = error as {
    code?: unknown;
    message?: unknown;
  };

  if (candidate.code === "EADDRINUSE") {
    return "Unable to start a local OpenRouter OAuth callback server. Please try again.";
  }

  if (typeof candidate.message === "string" && candidate.message.trim().length > 0) {
    return candidate.message.trim();
  }

  return "Failed to start local OAuth callback server.";
}

function callbackResponseHtml(hasError: boolean): string {
  const message = hasError
    ? "OpenRouter login failed. Return to Foundry and try again."
    : "OpenRouter login complete. Return to Foundry.";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>OpenRouter Login</title>
    <style>
      body { font-family: sans-serif; margin: 2rem; text-align: center; }
    </style>
  </head>
  <body>
    <p>${message}</p>
  </body>
</html>`;
}

function desktopLaunchResponseHtml(authUrl: string): string {
  const serializedUrl = JSON.stringify(authUrl);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="referrer" content="origin" />
    <title>OpenRouter Login</title>
  </head>
  <body>
    <p>Opening OpenRouter login...</p>
    <script>
      (() => {
        const authUrl = ${serializedUrl};
        window.location.replace(authUrl);
      })();
    </script>
  </body>
</html>`;
}

async function startDesktopCallbackServer(): Promise<DesktopCallbackServer> {
  const runtime = globalThis as typeof globalThis & {
    require?: (moduleName: string) => unknown;
  };
  const requireFn = runtime.require;
  if (typeof requireFn !== "function") {
    throw new Error("Desktop OAuth requires Foundry desktop runtime.");
  }

  const http = requireFn("http") as {
    createServer?: (handler: (request: unknown, response: unknown) => void) => {
      on: (event: string, listener: (...args: unknown[]) => void) => void;
      off: (event: string, listener: (...args: unknown[]) => void) => void;
      once: (event: string, listener: (...args: unknown[]) => void) => void;
      listen: (port: number, host?: string) => void;
      address: () => unknown;
      close: () => void;
    };
  };

  if (typeof http.createServer !== "function") {
    throw new Error("Desktop OAuth callback server is unavailable in this runtime.");
  }

  let latestPayload: OAuthCallbackPayload | null = null;
  let callbackBaseUrl = "";
  let authorizationUrl = "";

  const server = http.createServer((request: unknown, response: unknown) => {
    const req = request as { url?: string };
    const res = response as {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      end: (content?: string) => void;
    };

    const rawUrl = typeof req.url === "string" ? req.url : "/";
    const parsedUrl = new URL(rawUrl, callbackBaseUrl || "http://localhost");

    if (parsedUrl.searchParams.get(DESKTOP_LAUNCH_QUERY_PARAM) === "1") {
      if (!authorizationUrl) {
        res.statusCode = 503;
        res.setHeader("content-type", "text/plain; charset=utf-8");
        res.end("OpenRouter authorization is not ready.");
        return;
      }
      res.statusCode = 200;
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(desktopLaunchResponseHtml(authorizationUrl));
      return;
    }

    const isCallbackPath =
      parsedUrl.pathname === DESKTOP_CALLBACK_PRIMARY_PATH ||
      parsedUrl.pathname === DESKTOP_CALLBACK_LEGACY_PATH;

    if (!isCallbackPath) {
      res.statusCode = 404;
      res.setHeader("content-type", "text/plain; charset=utf-8");
      res.end("Not found");
      return;
    }

    latestPayload = {
      code: parsedUrl.searchParams.get("code") ?? undefined,
      state: parsedUrl.searchParams.get("state") ?? undefined,
      error: parsedUrl.searchParams.get("error") ?? undefined,
      errorDescription: parsedUrl.searchParams.get("error_description") ?? undefined,
    };

    const hasError = typeof latestPayload.error === "string" && latestPayload.error.trim().length > 0;
    res.statusCode = 200;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(callbackResponseHtml(hasError));
  });

  await new Promise<void>((resolve, reject) => {
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    const onError = (error: unknown) => {
      server.off("listening", onListening);
      reject(error);
    };
    server.once("listening", onListening);
    server.once("error", onError);
    server.listen(0, DESKTOP_CALLBACK_BIND_HOST);
  }).catch((error: unknown) => {
    throw new Error(getServerErrorMessage(error));
  });

  const address = server.address();
  const port =
    address &&
    typeof address === "object" &&
    !Array.isArray(address) &&
    typeof (address as { port?: unknown }).port === "number"
      ? (address as { port: number }).port
      : null;
  if (port === null) {
    server.close();
    throw new Error("Desktop OAuth callback server did not report its local port.");
  }

  callbackBaseUrl =
    "http://" + DESKTOP_CALLBACK_PUBLIC_HOST + ":" + String(port);

  return {
    callbackUrl: callbackBaseUrl,
    launcherUrl: callbackBaseUrl + "/?" + DESKTOP_LAUNCH_QUERY_PARAM + "=1",
    setAuthorizationUrl: (authUrl: string) => {
      authorizationUrl = authUrl;
    },
    getPayload: () => latestPayload,
    close: () => {
      try {
        server.close();
      } catch {
        // no-op
      }
    },
  };
}

async function waitForDesktopPayload(server: DesktopCallbackServer, expectedState: string): Promise<OAuthCallbackPayload> {
  return await new Promise<OAuthCallbackPayload>((resolve, reject) => {
    let settled = false;
    let timeoutId = 0;
    let pollId = 0;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(pollId);
      server.close();
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const succeed = (payload: OAuthCallbackPayload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    timeoutId = window.setTimeout(() => {
      fail(new Error("OpenRouter login timed out. Please try again."));
    }, OAUTH_TIMEOUT_MS);

    pollId = window.setInterval(() => {
      const payload = server.getPayload();
      if (!payload) {
        return;
      }

      if (typeof payload.state === "string" && payload.state !== expectedState) {
        return;
      }

      succeed(payload);
    }, OAUTH_POLL_MS);
  });
}

function openAuthTab(url: string): Window | null {
  try {
    return window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    return null;
  }
}

function navigateAuthTab(popup: Window | null, url: string): Window | null {
  if (popup && !popup.closed) {
    try {
      popup.location.href = url;
      return popup;
    } catch {
      // Ignore and fall through to opening a new tab.
    }
  }
  return openAuthTab(url);
}

async function waitForBrowserPayload(expectedState: string, popup: Window | null): Promise<OAuthCallbackPayload> {
  return await new Promise<OAuthCallbackPayload>((resolve, reject) => {
    let settled = false;
    let timeoutId = 0;
    let closeCheckId = 0;
    let pollId = 0;
    let callbackChannel: BroadcastChannel | null = null;

    const cleanup = () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("message", onWindowMessage);
      if (callbackChannel) {
        callbackChannel.removeEventListener("message", onBroadcastMessage);
        callbackChannel.close();
      }
      window.clearTimeout(timeoutId);
      window.clearInterval(closeCheckId);
      window.clearInterval(pollId);
      if (popup) {
        try {
          popup.close();
        } catch {
          // no-op
        }
      }
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const succeed = (payload: OAuthCallbackPayload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const consumePayload = (payload: OAuthCallbackPayload | null): boolean => {
      if (!payload) {
        return false;
      }
      if (payload.state !== expectedState) {
        return false;
      }
      clearBrowserPayload();
      succeed(payload);
      return true;
    };

    const onStorage = (event: StorageEvent) => {
      if (
        (event.key !== BROWSER_RESULT_STORAGE_KEY && event.key !== LEGACY_BROWSER_RESULT_STORAGE_KEY) ||
        !event.newValue
      ) {
        return;
      }
      try {
        consumePayload(normalizeCallbackPayload(JSON.parse(event.newValue)));
      } catch {
        // ignore malformed writes
      }
    };

    const consumeMessage = (value: unknown): void => {
      consumePayload(normalizeBrowserCallbackMessage(value));
    };

    const onWindowMessage = (event: MessageEvent<unknown>): void => {
      if (event.origin !== window.location.origin) {
        return;
      }
      if (popup && event.source !== popup) {
        return;
      }
      consumeMessage(event.data);
    };

    const onBroadcastMessage = (event: MessageEvent<unknown>): void => {
      consumeMessage(event.data);
    };

    if (typeof BroadcastChannel === "function") {
      try {
        callbackChannel = new BroadcastChannel(BROWSER_CALLBACK_CHANNEL_NAME);
        callbackChannel.addEventListener("message", onBroadcastMessage);
      } catch {
        callbackChannel = null;
      }
    }

    timeoutId = window.setTimeout(() => {
      fail(new Error("OpenRouter login timed out. Please try again."));
    }, OAUTH_TIMEOUT_MS);

    closeCheckId = window.setInterval(() => {
      if (consumePayload(readBrowserPayload())) {
        return;
      }
      if (popup && popup.closed) {
        fail(new Error("OpenRouter login window was closed before authentication completed."));
      }
    }, OAUTH_POLL_MS);

    pollId = window.setInterval(() => {
      consumePayload(readBrowserPayload());
    }, OAUTH_POLL_MS);

    window.addEventListener("storage", onStorage);
    window.addEventListener("message", onWindowMessage);
    consumePayload(readBrowserPayload());
  });
}

async function exchangeAuthorizationCode(code: string, codeVerifier: string): Promise<string> {
  const response = await fetch(OPENROUTER_EXCHANGE_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code,
      code_verifier: codeVerifier,
      code_challenge_method: "S256",
    }),
  });

  const payload = await response
    .json()
    .catch(() => ({} as OpenRouterKeyExchangeResponse));

  if (!response.ok) {
    const reason = parseErrorMessage(payload);
    const suffix = reason ? ` ${reason}` : "";
    throw new Error(`OpenRouter key exchange failed (${response.status} ${response.statusText}).${suffix}`);
  }

  const apiKey = typeof payload.key === "string" ? payload.key.trim() : "";
  if (!apiKey) {
    throw new Error("OpenRouter key exchange succeeded, but no API key was returned.");
  }

  return apiKey;
}

async function runBrowserFlow(): Promise<string> {
  const callbackUrl = buildBrowserCallbackUrl();
  assertBrowserOAuthUrlCompatibility(callbackUrl);
  const request = await createAuthorizationRequest(callbackUrl);
  clearBrowserPayload();
  writePendingBrowserState(request.state);
  try {
    const popup = openAuthTab(request.authUrl);
    const payload = await waitForBrowserPayload(request.state, popup);
    const code = extractAuthorizationCode(payload, request.state);
    return await exchangeAuthorizationCode(code, request.codeVerifier);
  } finally {
    clearPendingBrowserState();
  }
}

async function runDesktopFlow(): Promise<string> {
  const preOpenedTab = openAuthTab("about:blank");
  let callbackServer: DesktopCallbackServer | null = null;
  try {
    callbackServer = await startDesktopCallbackServer();
    const request = await createAuthorizationRequest(callbackServer.callbackUrl);
    callbackServer.setAuthorizationUrl(request.authUrl);
    navigateAuthTab(preOpenedTab, callbackServer.launcherUrl);
    const payload = await waitForDesktopPayload(callbackServer, request.state);
    const code = extractAuthorizationCode(payload, request.state);
    return await exchangeAuthorizationCode(code, request.codeVerifier);
  } finally {
    if (preOpenedTab && !preOpenedTab.closed) {
      try {
        preOpenedTab.close();
      } catch {
        // no-op
      }
    }
    callbackServer?.close();
  }
}

export function canUseDesktopOpenRouterOAuth(): boolean {
  return hasDesktopOAuthRuntime();
}

export async function connectWithOpenRouter(options: ConnectWithOpenRouterOptions): Promise<string> {
  if (options.mode === "auto") {
    if (hasDesktopOAuthRuntime()) {
      return await runDesktopFlow();
    }
    return await runBrowserFlow();
  }

  if (options.mode === "desktop") {
    return await runDesktopFlow();
  }
  return await runBrowserFlow();
}

