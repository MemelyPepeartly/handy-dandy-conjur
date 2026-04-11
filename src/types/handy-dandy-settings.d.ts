/** Handy Dandy Conjur custom settings namespace */
export {};

declare module "fvtt-types/configuration" {
  type HandyDandyOpenRouterModel = import("../scripts/openrouter/models").OpenRouterModelId;
  type HandyDandyOpenRouterImageModel = import("../scripts/openrouter/models").OpenRouterImageModelId;

  interface SettingConfig {
    "handy-dandy-conjur.OpenRouterApiKey": string;
    "handy-dandy-conjur.OpenRouterAuthMethod": string;
    "handy-dandy-conjur.OpenRouterModel": HandyDandyOpenRouterModel;
    "handy-dandy-conjur.OpenRouterImageModel": HandyDandyOpenRouterImageModel;
    "handy-dandy-conjur.OpenRouterTemperature": number;
    "handy-dandy-conjur.OpenRouterTopP": number;
    "handy-dandy-conjur.OpenRouterSeed": number;
    "handy-dandy-conjur.OpenRouterEnableWebSearch": boolean;
    "handy-dandy-conjur.OpenRouterWebSearchMaxResults": number;
    "handy-dandy-conjur.GeneratedImageDirectory": string;
    "handy-dandy-conjur.EnforceTransparentGeneratedImages": boolean;
    "handy-dandy-conjur.TransparentImageGenerationMaxAttempts": number;
    "handy-dandy-conjur.developerDumpInvalidJson": boolean;
    "handy-dandy-conjur.developerDumpAjvErrors": boolean;
  }
}

export {};
