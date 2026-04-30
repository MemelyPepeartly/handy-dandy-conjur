declare global {
  namespace foundry {
    interface Game {
      // Make sure the Game type has the 'ready' property
      ready: boolean;
    }
  }

  interface UninitializedGame extends Partial<ReadyGame> {}
  interface InitGame extends Partial<ReadyGame> {}
  interface I18nInitGame extends Partial<ReadyGame> {}
  interface SetupGame extends Partial<ReadyGame> {}
  interface ReadyGame {
    handyDandy?: Game["handyDandy"];
  }

  let game: ReadyGame;
}

declare module "#configuration" {
  namespace Hooks {
    interface HookConfig {
      renderItemSheetPF2e: (app: ItemSheet, html: JQuery<HTMLElement>) => void;
      renderActorSheetPF2e: (app: ActorSheet, html: JQuery<HTMLElement>) => void;
    }
  }
}

// Instead of creating a ReadyGame interface that conflicts with existing types,
// we'll create our own interface for use with type assertions
interface AssumeGameReady extends ReadyGame {}

// This ensures this file is treated as a module
export { AssumeGameReady };