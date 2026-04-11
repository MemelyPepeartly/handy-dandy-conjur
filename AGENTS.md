# Handy Dandy Conjur Agent Instructions

## Scope
- Applies to this repository only.
- Handy Dandy Conjur is the AI/OpenRouter leaf module and depends on Handy Dandy Core.

## Product Intent
- Conjur owns OpenRouter auth/runtime, PF2E generation, validation, migrations, import mapping, and AI-driven UI flows.
- User-facing language should remain OpenRouter-oriented.
- Preserve PF2E correctness and generated-output recovery behavior.

## Architecture
- Bootstrap and Core registration: `src/scripts/module.ts`
- OpenRouter runtime: `src/scripts/openrouter/*`
- Shared generation pipeline: `src/scripts/generation/*`
- Prompt builders: `src/scripts/prompts/*`
- Schemas and migrations: `src/scripts/schemas/index.ts`, `src/scripts/migrations/index.ts`
- UI flows: `src/scripts/flows/*`

## Guardrails
- Register toolbar features into Core; do not recreate shared toolbar infrastructure here.
- Preserve `game.handyDandy.generation.*` and `game.handyDandy.flows.*`.
- Keep browser and desktop OAuth flows working together.
- Never discard successful generated payloads if import/application fails.

## Build and Verification
- `npm ci`
- `npx tsc --noEmit`
- `npm run build`

## Documentation
- Update `README.md`, `docs/development.md`, manifests, and typings when changing public behavior or settings.
