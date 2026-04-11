# Development Guide

Handy Dandy Conjur owns the OpenRouter and AI generation stack.

## Add or extend a generation feature

1. Put prompt/schema transport through the shared pipeline in `src/scripts/generation/pipeline.ts`.
2. Keep orchestration in `src/scripts/generation/index.ts`.
3. Add or update prompt builders in `src/scripts/prompts/*`.
4. Add or update schemas and migrations together in `src/scripts/schemas/index.ts` and `src/scripts/migrations/index.ts`.
5. Register UI entrypoints through Core from `src/scripts/module.ts`.

## OpenRouter work

1. Keep auth, model selection, and runtime behavior in `src/scripts/openrouter/*`.
2. Preserve user-scoped settings and OpenRouter-first terminology.
3. Keep browser and desktop OAuth flows working; update callback templates and runtime readers together.

## Guardrails

- Preserve `game.handyDandy.generation.*` and `game.handyDandy.flows.*`.
- Keep PF2E correctness ahead of creativity.
- Never discard successful generated output on import failure; use recovery UI paths.
- Do not move generic runtime/toolbar code into Conjur; register into Core instead.
