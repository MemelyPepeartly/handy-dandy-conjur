import { OpenAI } from "openai";
import { CONSTANTS } from "../constants";
import { OpenRouterClient } from "./client";
import {
  createOpenRouterAttributionHeaders,
  OPENROUTER_API_BASE_URL,
} from "./api";

const safeReadSetting = (key: string): unknown => {
  try {
    return game.settings?.get(CONSTANTS.MODULE_ID as never, key as never);
  } catch {
    return undefined;
  }
};

const readSettingString = (key: string): string => {
  const value = safeReadSetting(key);
  return typeof value === "string" ? value.trim() : "";
};

export function readConfiguredApiKey(): string {
  return readSettingString("OpenRouterApiKey");
}

export function createOpenRouterSdk(apiKey: string): OpenAI {
  return new OpenAI({
    apiKey,
    baseURL: OPENROUTER_API_BASE_URL,
    dangerouslyAllowBrowser: true,
    defaultHeaders: createOpenRouterAttributionHeaders(),
  });
}

export function initializeOpenRouterClientFromSettings(): void {
  const namespace = game.handyDandy;
  if (!namespace) {
    return;
  }

  const apiKey = readConfiguredApiKey();
  if (!apiKey) {
    namespace.openRouterSdk = null;
    namespace.openRouterClient = null;
    return;
  }

  const openRouterSdk = createOpenRouterSdk(apiKey);
  namespace.openRouterSdk = openRouterSdk;
  namespace.openRouterClient = OpenRouterClient.fromSettings(openRouterSdk);
}
