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

## OpenRouter Integration

- Authentication is user-scoped. Manual API keys remain supported, while OAuth
  uses S256 PKCE. Foundry desktop uses a temporary localhost callback port;
  browser OAuth returns through the active HTTPS or localhost Foundry route
  so it does not depend on executable module HTML assets.
- Structured PF2E data uses the stable Chat Completions API with strict
  `json_schema` output and a function-tool fallback for schemas that need it.
- Provider routing requests parameter-compatible endpoints first, then retains
  Conjur's recovery retries for web-search, provider, and optional-parameter
  incompatibilities.
- Optional grounding uses OpenRouter's `openrouter:web_search` server tool.
  OpenRouter currently labels server tools beta, so Conjur keeps a no-search
  routing fallback. Image workflows use the dedicated `/api/v1/images` API
  and the dedicated image-model capability catalog.
- All OpenRouter requests use stable app-attribution headers and surface
  in-band generation errors, request identifiers, costs, and retry guidance
  when OpenRouter provides them.

The default text model is OpenRouter's rolling OpenAI mini alias,
`~openai/gpt-mini-latest`. Existing user-selected models are preserved.
The default image model remains `openai/gpt-5-image-mini`.

Current upstream references:

- [OpenRouter API overview](https://openrouter.ai/docs/api/reference/overview)
- [Structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs)
- [Web-search server tool](https://openrouter.ai/docs/guides/features/server-tools/web-search)
- [Dedicated Image API](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)
- [OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth)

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
