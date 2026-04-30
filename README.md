# Handy Dandy Conjur

Handy Dandy Conjur is the AI leaf module in the Handy Dandy family.
It depends on `handy-dandy-core` and owns the OpenRouter integration,
PF2E generation/remix flows, schema validation, structured output pipeline,
and image-generation workflows.

## Responsibilities

- OpenRouter auth, model management, and runtime client setup.
- PF2E prompt generation, validation, migrations, and import mapping.
- Prompt Workbench, Rule Element Generator, and AI-driven remix flows.
- Shared AI services exposed back onto `game.handyDandy.generation.*`
  and `game.handyDandy.flows.*`.

## Dependencies

- Requires `handy-dandy-core`.
- Targets Foundry V14.
- Targets the PF2E system.

## Development

```bash
npm ci
npx tsc --noEmit
npm run build
```

For local Foundry deployment:

```bash
npm run deploy:local
```

## Important Files

- `src/scripts/module.ts`: Conjur bootstrap and Core registration.
- `src/scripts/openrouter/*`: auth, client, runtime, and model catalog.
- `src/scripts/generation/*`: shared generation pipeline and orchestration.
- `src/scripts/flows/*`: Prompt Workbench, credits UI, remix flows, and generators.
- `src/scripts/setup/settings.ts`: Conjur-specific settings registration.

## Notes

- Conjur should not own generic toolbar infrastructure; register into Core instead.
- Preserve compatibility on `game.handyDandy.generation.*` and `game.handyDandy.flows.*`.
- Prefer extending the shared generation pipeline over adding isolated feature-specific clients.

## Docs

- [Development Guide](docs/development.md)
