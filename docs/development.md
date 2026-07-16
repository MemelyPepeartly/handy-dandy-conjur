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
3. Keep browser and desktop OAuth flows working. Browser OAuth must return to
   the active Foundry route and be captured during module bootstrap; Foundry
   serves module HTML assets as plain text, so do not add a standalone HTML
   callback page. Desktop OAuth continues to use the temporary localhost server.

### Integration contract

- `src/scripts/openrouter/api.ts` owns the base URL, app attribution, raw-fetch
  error normalization, in-band error detection, and `Retry-After` handling.
- Keep structured text generation on stable Chat Completions rather than the
  beta Responses API. Send strict
  `response_format.json_schema` plus `provider.require_parameters: true`;
  use the forced function-tool path for schemas that cannot use strict
  structured output.
- Web grounding is the beta `openrouter:web_search` server tool. Keep the
  no-search routing fallback; do not restore the deprecated web plugin payload
  or `:online` model suffix.
- Image generation is a direct `POST /api/v1/images` request. Discover
  image models and accepted request fields through `GET /api/v1/images/models`;
  an absent capability key means the field must not be sent.
- Discover text capabilities from the current user model catalog when a key is
  available, with the public text catalog and a small built-in catalog as
  recovery paths.
- Preserve the generated-output recovery contract: an OpenRouter or import
  failure must not discard valid output that can still be reviewed or saved.

When the upstream contract changes, update the request builder, capability
catalog, settings/help text, and these notes together. Verify with
`npx tsc --noEmit` and `npm run build`.

## Guardrails

- Preserve `game.handyDandy.generation.*` and `game.handyDandy.flows.*`.
- Keep PF2E correctness ahead of creativity.
- Never discard successful generated output on import failure; use recovery UI paths.
- Do not move generic runtime/toolbar code into Conjur; register into Core instead.
