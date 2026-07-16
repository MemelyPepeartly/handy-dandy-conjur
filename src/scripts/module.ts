import { registerSettings } from "./setup/settings";
import { CONSTANTS } from "./constants";
import { OpenAI } from "openai";
import { OpenRouterClient } from "./openrouter/client";
import { DEFAULT_OPENROUTER_IMAGE_MODEL, DEFAULT_OPENROUTER_MODEL } from "./openrouter/models";
import { createDevNamespace, canUseDeveloperTools, type DevNamespace } from "./dev/tools";
import { registerNpcRuleElementsButton } from "./ui/npc-rule-elements-button";
import { registerNpcPortraitRegenerateButton } from "./ui/npc-portrait-regenerate-button";
import { registerNpcRemixSectionButtons } from "./ui/npc-remix-section-buttons";
import { registerItemImageGenerateButton } from "./ui/item-image-generate-button";
import { registerItemDescriptionFormatFixButton } from "./ui/item-description-format-fix-button";
import {
  DEFAULT_GENERATION_SEED,
  generateAction,
  generateActor,
  generateItem,
  type GenerationProgressUpdate,
  type GenerateOptions,
} from "./generation";
import type { ActionPromptInput, ActorPromptInput, ItemPromptInput } from "./prompts";
import type {
  ActionSchemaData,
  ActorGenerationResult,
  ItemSchemaData,
} from "./schemas";
import { generateWorkbenchEntry } from "./flows/prompt-workbench";
import { runPromptWorkbenchFlow } from "./flows/prompt-workbench-ui";
import { runRuleElementGeneratorFlow } from "./flows/rule-element-generator-ui";
import { runOpenRouterCreditsFlow } from "./flows/openrouter-credits-ui";
import { ensureValid } from "./validation/ensure-valid";
import { importAction } from "./mappers/import";
import { initializeOpenRouterClientFromSettings } from "./openrouter/runtime";
import { generateMapMarkerBoxText } from "./map-markers/generation";
import { captureOpenRouterBrowserOAuthCallback } from "./openrouter/oauth";

const LEGACY_MODULE_ID = "handy-dandy" as const;

const LEGACY_SETTING_DEFAULTS = [
  { key: "OpenRouterApiKey", defaultValue: "" },
  { key: "OpenRouterAuthMethod", defaultValue: "" },
  { key: "OpenRouterModel", defaultValue: DEFAULT_OPENROUTER_MODEL },
  { key: "OpenRouterImageModel", defaultValue: DEFAULT_OPENROUTER_IMAGE_MODEL },
  { key: "OpenRouterTemperature", defaultValue: 0.2 },
  { key: "OpenRouterTopP", defaultValue: 1 },
  { key: "OpenRouterSeed", defaultValue: Number.NaN },
  { key: "OpenRouterEnableWebSearch", defaultValue: true },
  { key: "OpenRouterWebSearchMaxResults", defaultValue: 5 },
  { key: "GeneratedImageDirectory", defaultValue: "handy-dandy" },
  { key: "EnforceTransparentGeneratedImages", defaultValue: true },
  { key: "TransparentImageGenerationMaxAttempts", defaultValue: 3 },
  { key: "developerDumpInvalidJson", defaultValue: false },
  { key: "developerDumpAjvErrors", defaultValue: false },
] as const;

type GeneratorFunction<TInput, TResult> = (
  input: TInput,
  options: GenerateOptions,
) => Promise<TResult>;

interface BoundGenerationOptions {
  seed?: number;
  openRouterClient?: Pick<OpenRouterClient, "generateWithSchema">;
  onProgress?: (update: GenerationProgressUpdate) => void;
}

type BoundGenerateAction = (
  input: ActionPromptInput,
  options?: BoundGenerationOptions,
) => Promise<ActionSchemaData>;

type BoundGenerateItem = (
  input: ItemPromptInput,
  options?: BoundGenerationOptions,
) => Promise<ItemSchemaData>;

type BoundGenerateActor = (
  input: ActorPromptInput,
  options?: BoundGenerationOptions,
) => Promise<ActorGenerationResult>;

type BoundGenerateMapMarkerBoxText = typeof generateMapMarkerBoxText;

interface HandyDandyToolRegistration {
  id: string;
  title: string;
  icon: string;
  description: string;
  location: string;
  onClick?: () => void | Promise<void>;
  buttonLabel?: string;
  buttonIcon?: string;
  showInHandyGroup?: boolean;
}

interface HandyDandyCoreApi {
  registerTool: (tool: HandyDandyToolRegistration) => void;
}

let setupCompletion = Promise.resolve();

captureOpenRouterBrowserOAuthCallback();

declare global {
  interface Game {
    handyDandy?: {
      openRouterSdk: OpenAI | null;
      openRouterClient: OpenRouterClient | null;
      refreshAIClient: () => void;
      generation: Record<string, unknown> & {
        generateAction: BoundGenerateAction;
        generateItem: BoundGenerateItem;
        generateActor: BoundGenerateActor;
        generateMapMarkerBoxText: BoundGenerateMapMarkerBoxText;
      };
      applications: Record<string, unknown>;
      dev: DevNamespace;
      flows: Record<string, unknown> & {
        promptWorkbench: typeof generateWorkbenchEntry;
        ruleElementGenerator: typeof runRuleElementGeneratorFlow;
      };
      core: HandyDandyCoreApi;
    };
  }
}

registerNpcRuleElementsButton();
registerNpcPortraitRegenerateButton();
registerNpcRemixSectionButtons();
registerItemImageGenerateButton();
registerItemDescriptionFormatFixButton();

function bindGenerator<TInput, TResult>(
  fn: GeneratorFunction<TInput, TResult>,
): (input: TInput, options?: BoundGenerationOptions) => Promise<TResult> {
  return async (input: TInput, options: BoundGenerationOptions = {}) => {
    const { openRouterClient: explicitClient, seed, onProgress } = options;
    const openRouterClient = explicitClient ?? game.handyDandy?.openRouterClient;
    if (!openRouterClient) {
      throw new Error(`${CONSTANTS.MODULE_NAME} | AI client has not been initialised`);
    }

    return fn(input, {
      openRouterClient,
      seed: seed ?? DEFAULT_GENERATION_SEED,
      onProgress,
    });
  };
}

function requireHandyDandyCore(): NonNullable<Game["handyDandy"]> {
  const namespace = game.handyDandy;
  if (!namespace?.core) {
    ui.notifications?.error(`${CONSTANTS.MODULE_NAME} requires Handy Dandy Core to be installed and active.`);
    throw new Error(`${CONSTANTS.MODULE_NAME} requires Handy Dandy Core.`);
  }

  return namespace;
}

function registerCoreTools(core: HandyDandyCoreApi): void {
  core.registerTool({
    id: "prompt-workbench",
    title: "Prompt Workbench",
    icon: "fa-solid fa-hat-wizard",
    description:
      "Feed a single prompt for an action, item, or creature and receive ready-to-import JSON with download options.",
    location: "Scene Controls -> Handy Dandy Tools -> Prompt Workbench",
    onClick: runPromptWorkbenchFlow,
    buttonLabel: "Open Prompt Workbench",
    buttonIcon: "fas fa-hat-wizard",
  });

  core.registerTool({
    id: "rule-element-generator",
    title: "Rule Element Generator",
    icon: "fa-solid fa-gears",
    description:
      "Generate PF2E-ready rule elements for system.rules with schema-validated JSON output and copy/download actions.",
    location: "Scene Controls -> Handy Dandy Tools -> Rule Element Generator",
    onClick: runRuleElementGeneratorFlow,
    buttonLabel: "Open Rule Element Generator",
    buttonIcon: "fas fa-gears",
  });

  core.registerTool({
    id: "openrouter-credits",
    title: "OpenRouter Credits",
    icon: "fa-solid fa-wallet",
    description:
      "View current OpenRouter account credits and API-key limit usage for your connected user.",
    location: "Scene Controls -> Handy Dandy Tools -> OpenRouter Credits",
    onClick: runOpenRouterCreditsFlow,
    buttonLabel: "Open Credits Snapshot",
    buttonIcon: "fas fa-wallet",
  });
}

function safeGetSetting(moduleId: string, key: string): unknown {
  try {
    return game.settings?.get(moduleId as never, key as never);
  } catch {
    return undefined;
  }
}

function isUnsetSettingValue(value: unknown, defaultValue: unknown): boolean {
  if (typeof defaultValue === "string") {
    return typeof value !== "string" || value.trim() === defaultValue;
  }

  if (typeof defaultValue === "number") {
    if (Number.isNaN(defaultValue)) {
      return typeof value !== "number" || Number.isNaN(value);
    }

    return typeof value !== "number" || value === defaultValue;
  }

  return value === undefined || value === null || value === defaultValue;
}

async function migrateLegacySettings(): Promise<void> {
  const settings = game.settings;
  if (!settings) {
    return;
  }

  for (const setting of LEGACY_SETTING_DEFAULTS) {
    const currentValue = safeGetSetting(CONSTANTS.MODULE_ID, setting.key);
    const legacyValue = safeGetSetting(LEGACY_MODULE_ID, setting.key);
    if (!isUnsetSettingValue(currentValue, setting.defaultValue)) {
      continue;
    }
    if (isUnsetSettingValue(legacyValue, setting.defaultValue)) {
      continue;
    }

    try {
      await settings.set(CONSTANTS.MODULE_ID as never, setting.key as never, legacyValue as never);
    } catch (error) {
      console.warn(`${CONSTANTS.MODULE_NAME} | Failed to migrate legacy setting ${setting.key}`, error);
    }
  }
}

Hooks.once("init", async () => {
  console.log(`${CONSTANTS.MODULE_NAME} | init`);
  await registerSettings();

  await loadTemplates({
    "openrouter-account": `${CONSTANTS.TEMPLATE_PATH}/openrouter-account.hbs`,
    "openrouter-credits": `${CONSTANTS.TEMPLATE_PATH}/openrouter-credits.hbs`,
    "openrouter-model-manager": `${CONSTANTS.TEMPLATE_PATH}/openrouter-model-manager.hbs`,
    "npc-rule-elements-editor": `${CONSTANTS.TEMPLATE_PATH}/npc-rule-elements-editor.hbs`,
    "prompt-workbench-loading": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-loading.hbs`,
    "prompt-workbench-generation-setup": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-generation-setup.hbs`,
    "prompt-workbench-history-list": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-history-list.hbs`,
    "prompt-workbench-history-placeholder": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-history-placeholder.hbs`,
    "prompt-workbench-entry-detail": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-entry-detail.hbs`,
    "remix-summary-dialog": `${CONSTANTS.TEMPLATE_PATH}/remix-summary-dialog.hbs`,
    "prompt-workbench-request": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-request.hbs`,
    "prompt-workbench-result": `${CONSTANTS.TEMPLATE_PATH}/prompt-workbench-result.hbs`,
    "rule-element-generator-request": `${CONSTANTS.TEMPLATE_PATH}/rule-element-generator-request.hbs`,
    "rule-element-generator-loading": `${CONSTANTS.TEMPLATE_PATH}/rule-element-generator-loading.hbs`,
    "rule-element-generator-result": `${CONSTANTS.TEMPLATE_PATH}/rule-element-generator-result.hbs`,
    "generation-recovery-dialog": `${CONSTANTS.TEMPLATE_PATH}/generation-recovery-dialog.hbs`,
  });
});

Hooks.once("setup", () => {
  const namespace = requireHandyDandyCore();

  const generation = {
    generateAction: bindGenerator(generateAction),
    generateItem: bindGenerator(generateItem),
    generateActor: bindGenerator(generateActor),
    generateMapMarkerBoxText,
  } as const;

  const devNamespace = createDevNamespace({
    canAccess: canUseDeveloperTools,
    generateAction: generation.generateAction,
    ensureValid,
    importAction,
    console,
  });

  namespace.openRouterSdk = null;
  namespace.openRouterClient = null;
  namespace.refreshAIClient = initializeOpenRouterClientFromSettings;
  namespace.generation = {
    ...namespace.generation,
    ...generation,
  };
  namespace.dev = devNamespace;
  namespace.flows = {
    ...namespace.flows,
    promptWorkbench: generateWorkbenchEntry,
    ruleElementGenerator: runRuleElementGeneratorFlow,
  };

  registerCoreTools(namespace.core);

  setupCompletion = migrateLegacySettings();
});

Hooks.once("ready", () => {
  void setupCompletion.finally(() => {
    initializeOpenRouterClientFromSettings();
    if (game.handyDandy?.openRouterClient) {
      console.log(`${CONSTANTS.MODULE_NAME} | OpenRouter client initialised`);
    } else {
      console.log(`${CONSTANTS.MODULE_NAME} | OpenRouter client not configured for this user`);
    }
  });
});
