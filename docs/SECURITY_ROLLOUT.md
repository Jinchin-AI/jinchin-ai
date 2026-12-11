# Security and audit rollout (2026-12-11)

What changed:

- **Supabase:** every visitor gets an anonymous Supabase session (no login screen). Rows record `user_id` / `resolved_by`. Signed-in visitors can read all rows, insert their own, and only close open reviews. Nobody can delete. The publishable key alone gets nothing once step 2 runs.
- **Backend:** the browser no longer reaches Modal directly. `frontend/src/app/api/[...path]/route.ts` forwards only the site's endpoints and adds the secret `x-jinchin-key`. The backend refuses requests without it (when `JINCHIN_API_KEY` is set) and limits work per visitor IP (429 with a Mongolian message).
- **Memory:** a past approval no longer replaces the AI's code. If they agree the row is ready; if they disagree the row goes to «Шалгах» with both codes to choose from.
- **Confidence:** `confidence` is now the LLM's estimate capped by signals (`confidence_signals`): code outside the shortlist 0.45, clarifying question 0.55, failed self-check 0.6, found only after re-search 0.75, different heading from search 0.85, different subheading 0.92. The raw value is kept as `llm_confidence`. The caps are hand-set, not calibrated yet. `JINCHIN_SELF_CHECK=1` adds a 2nd run (doubles Gemini cost).
- **Audit trail:** each decision stores `nat_code, model, prompt_version, tariff_edition, confidence, reason` plus the user.

## Order (each step keeps the live site working)

1. **Backup:** done on 2026-12-11. `backups/decisions-2026-12-11.json` and `.sql` (git-ignored, 86 rows).
2. **Supabase:** turn on Authentication → Sign In / Providers → *Allow anonymous sign-ins*, then run `docs/supabase_v2_1_before_deploy.sql`. The old site keeps working: its anon policies are untouched.
3. **Vercel:** add the env var `JINCHIN_API_KEY` (value from `openssl rand -hex 32`, Production) and deploy the frontend (`npx vercel deploy --prod` from `frontend/`). Modal ignores the header until step 4, so nothing breaks.
4. **Modal (backend owner):** set `JINCHIN_API_KEY` to the same value and `JINCHIN_CORS=https://jinchin-ai.vercel.app`, then redeploy. Check: `curl <modal-url>/health` → 401; the site still classifies.
5. Save one decision on the live site, then run `docs/supabase_v2_2_after_deploy.sql`. Check: an anonymous `curl` to `/rest/v1/decisions` returns `[]` or 401.

Rollback: step 5 → the rollback lines at the bottom of `supabase_v2_2_after_deploy.sql`; step 4 → unset `JINCHIN_API_KEY` on Modal; step 3 → redeploy the previous Vercel deployment.

Known limits: the rate limit lives in each Modal container's memory. Anyone can still create an anonymous Supabase session and add junk rows under their own `user_id`; those rows can be deleted by `user_id`. Supabase rate-limits anonymous sign-ins per IP; add a CAPTCHA if that is abused. Audit fields are reported by the browser, not signed by the server.

## Also fixed (bugs 6–10 of the audit)

- **7-digit codes:** gaali.mn's 7-digit group headers (95 of them, e.g. 2106901) are dropped from the 8-digit lists and shown as a label on their children ("Адууны мах › Ястай"). Done in both `backend/jinchin_search.py` and `frontend/src/lib/api.ts`, so the live site is fixed even before Modal is redeployed.
- **Explanations:** the prompt now forbids product facts that are not in the description (an assumption must be stated and asked about) and allows citing a chapter note only if its text was supplied. Each result returns `notes_used`; the lookup card shows those excerpts under «Үндэслэл».
- **Cold start:** run `scripts/warm.sh 90` 10 minutes before the demo. Better, for demo day only: the Modal owner sets `min_containers=1` on the web function and redeploys, then sets it back after (an always-on container costs money).
- **Gemini key** is sent as the `x-goog-api-key` header, not in the URL.
- **Tariff edition** is returned by `/health` and in every result (`tariff_edition`), and saved with each decision.
