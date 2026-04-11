/** Handy Dandy Conjur custom flags namespace */
export {};

declare module "fvtt-types/configuration" {
  interface FlagConfig {
    User: {
      "handy-dandy-conjur": {
        workbenchHistory: unknown[];
      };
    };
  }
}
