# venue-ops what-if brief Worker

Writes the "Ask AI for a brief" text on the what-if planner with Gemini, so the API key never reaches the page.
It accepts only the what-if form fields, checks each one, recomputes the score itself, and rejects any AI text
that uses a number not in the facts (the page then gets the template brief).

## Deploy (once, from this folder)

```bash
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

`wrangler deploy` prints the Worker's URL. Put it in `WORKER_URL` at the top of `../app.mjs` and push.
To allow another page to call it, add its origin to `ALLOWED_ORIGINS` in `wrangler.toml` and deploy again.

Limits: 10 requests a minute per visitor (`LIMITER`), request bodies over 1 KB refused.

Tests: `node --test` from the repo root.
