import { CONSTANTS } from "../constants";
import { initializeOpenRouterClientFromSettings } from "../openrouter/runtime";
import { canUseDesktopOpenRouterOAuth, connectWithOpenRouter } from "../openrouter/oauth";

import appv1 = foundry.appv1;

interface OpenRouterAccountViewData {
  isConnected: boolean;
  keyPreview: string;
  authMethodLabel: string;
  manualApiKey: string;
}

interface SettingsAccessor {
  get: (namespace: string, key: string) => unknown;
  set: (namespace: string, key: string, value: unknown) => Promise<unknown>;
}

const getSettingsAccessor = (): SettingsAccessor | null => {
  const settings = game.settings;
  if (!settings) {
    return null;
  }
  return settings as unknown as SettingsAccessor;
};

const readStringSetting = (key: string): string => {
  const settings = getSettingsAccessor();
  if (!settings) {
    return "";
  }

  try {
    const value = settings.get(CONSTANTS.MODULE_ID, key);
    return typeof value === "string" ? value.trim() : "";
  } catch {
    return "";
  }
};

const summarizeApiKey = (apiKey: string): string => {
  if (apiKey.length <= 8) {
    return "****";
  }
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
};

const authMethodLabel = (method: string): string => {
  if (method === "oauth") return "Connected via OpenRouter OAuth";
  if (method === "manual") return "Connected via manually entered API key";
  return "Connected";
};

export class OpenRouterAccountSettings extends appv1.api.FormApplication {
  #isBusy = false;

  constructor(options?: Partial<appv1.api.FormApplication.Options>) {
    super(undefined, options);
  }

  static override get defaultOptions(): appv1.api.FormApplication.Options {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "handy-dandy-openrouter-account",
      title: "OpenRouter Account",
      template: `${CONSTANTS.TEMPLATE_PATH}/openrouter-account.hbs`,
      width: 560,
      height: "auto",
      closeOnSubmit: false,
      submitOnChange: false,
      classes: ["handy-dandy", "openrouter-account"],
    });
  }

  override async getData(): Promise<OpenRouterAccountViewData> {
    const apiKey = readStringSetting("OpenRouterApiKey");
    const method = readStringSetting("OpenRouterAuthMethod");

    return {
      isConnected: apiKey.length > 0,
      keyPreview: apiKey.length > 0 ? summarizeApiKey(apiKey) : "",
      authMethodLabel: authMethodLabel(method),
      manualApiKey: apiKey,
    };
  }

  override activateListeners(html: JQuery): void {
    super.activateListeners(html);

    html.find<HTMLButtonElement>("button[data-action='oauth-connect']").on("click", (event) => {
      event.preventDefault();
      void this.#onOAuthConnectRequested();
    });

    html.find<HTMLButtonElement>("button[data-action='disconnect']").on("click", (event) => {
      event.preventDefault();
      void this.#onDisconnect();
    });
  }

  protected override async _updateObject(
    _event: Event,
    formData: Record<string, unknown>,
  ): Promise<void> {
    const settings = getSettingsAccessor();
    if (!settings) {
      throw new Error(`${CONSTANTS.MODULE_NAME} | Settings are not available.`);
    }

    const apiKeyValue = formData["manualApiKey"];
    const apiKey = typeof apiKeyValue === "string" ? apiKeyValue.trim() : "";

    await settings.set(CONSTANTS.MODULE_ID, "OpenRouterApiKey", apiKey);
    await settings.set(CONSTANTS.MODULE_ID, "OpenRouterAuthMethod", apiKey ? "manual" : "");

    initializeOpenRouterClientFromSettings();

    if (apiKey) {
      ui.notifications?.info(`${CONSTANTS.MODULE_NAME} | OpenRouter API key saved for your user.`);
    } else {
      ui.notifications?.info(`${CONSTANTS.MODULE_NAME} | OpenRouter API key removed for your user.`);
    }

    this.render();
  }

  async #onOAuthConnectRequested(): Promise<void> {
    if (this.#isBusy) {
      return;
    }

    const destination = canUseDesktopOpenRouterOAuth()
      ? "your default browser"
      : "the new tab";
    ui.notifications?.info(
      CONSTANTS.MODULE_NAME + " | Complete OpenRouter login in " + destination + ".",
    );
    await this.#onOAuthConnect({ mode: "auto" });
  }

  async #onOAuthConnect(options: { mode: "auto" | "browser" | "desktop" }): Promise<void> {
    if (this.#isBusy) {
      return;
    }

    this.#isBusy = true;
    try {
      const settings = getSettingsAccessor();
      if (!settings) {
        throw new Error("Settings are not available.");
      }

      const apiKey = await connectWithOpenRouter({
        mode: options.mode,
      });
      await settings.set(CONSTANTS.MODULE_ID, "OpenRouterApiKey", apiKey);
      await settings.set(CONSTANTS.MODULE_ID, "OpenRouterAuthMethod", "oauth");
      initializeOpenRouterClientFromSettings();
      ui.notifications?.info(`${CONSTANTS.MODULE_NAME} | OpenRouter account connected for your user.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("Failed to create or update app while creating auth code")) {
        ui.notifications?.error(
          CONSTANTS.MODULE_NAME +
            " | OpenRouter could not register this callback URL. Use Foundry over HTTPS, " +
            "use the desktop app's localhost flow, or enter a manual API key.",
        );
        console.error(CONSTANTS.MODULE_NAME + " | OpenRouter OAuth app registration failed", error);
        return;
      }
      if (
        message.includes("Desktop OAuth requires Foundry desktop runtime.") ||
        message.includes("Desktop OAuth callback server is unavailable in this runtime.") ||
        message.includes("local OpenRouter OAuth callback server") ||
        message.includes("callback server did not report its local port")
      ) {
        ui.notifications?.error(
          CONSTANTS.MODULE_NAME +
            " | Desktop OAuth callback runtime is unavailable. Use browser OAuth over HTTPS " +
            "or localhost, or enter a manual OpenRouter API key.",
        );
        return;
      }
      ui.notifications?.error(`${CONSTANTS.MODULE_NAME} | OpenRouter login failed: ${message}`);
    } finally {
      this.#isBusy = false;
      this.render();
    }
  }

  async #onDisconnect(): Promise<void> {
    if (this.#isBusy) {
      return;
    }

    this.#isBusy = true;
    try {
      const settings = getSettingsAccessor();
      if (!settings) {
        throw new Error("Settings are not available.");
      }

      const userApiKey = readStringSetting("OpenRouterApiKey");
      if (!userApiKey) {
        ui.notifications?.info(`${CONSTANTS.MODULE_NAME} | No user-scoped OpenRouter key is currently connected.`);
        return;
      }

      await settings.set(CONSTANTS.MODULE_ID, "OpenRouterApiKey", "");
      await settings.set(CONSTANTS.MODULE_ID, "OpenRouterAuthMethod", "");
      initializeOpenRouterClientFromSettings();
      ui.notifications?.info(`${CONSTANTS.MODULE_NAME} | OpenRouter account disconnected for your user.`);
    } finally {
      this.#isBusy = false;
      this.render();
    }
  }
}
