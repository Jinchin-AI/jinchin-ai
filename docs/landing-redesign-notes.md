# Landing page: work so far (2026-12-22)

Status: the current landing page is built but **not liked; a stunning redesign is wanted**. The redesign was stopped
after the research step. No redesign code is written. Nothing below is committed or live.

## 1. Built today

**Visitor flow**
- `/` is the public landing page, `/demo` is the demo request form, and the invoice upload moved to `/invoice`.
- After login, a senior goes to `/queue` and every other role to `/dashboard`. Someone signed in never sees the landing page.
- Demo requests are saved in `app_demo_requests` (Supabase) or `demo_requests` (local). There is no page or email for them yet.

**Motion** (library: `motion`, the new name of Framer Motion)
- Live demo on the landing page: three products, replaying real AI answers recorded on 2026-12-22. It does not call the AI.
- On «Нэг бараа» the code arrives in pairs of digits.
- With "reduce motion" on, the landing demo shows its answer at once. The rolling codes and the countdown also stop.
- Blur removed from the entrance animations.

**Main files** (under `frontend/src/`)

| What | File |
|---|---|
| Landing page | `components/landing.tsx`, `app/page.tsx` |
| Live demo and its recorded answers | `components/live-demo.tsx`, `lib/landing-demo.ts` |
| Shared motion pieces | `components/motion.tsx`, `components/use-calm.ts` |
| Four steps section | `components/invoice/how-it-works.tsx` |
| Demo request | `app/demo/`, `components/auth/demo-request-form.tsx`, `lib/server/demo-requests.ts` |
| Who goes where | `proxy.ts`, `lib/roles.ts` |

**Checks**
- 368 tests, lint and the production build passed.
- The landing page passed the axe accessibility check and fits phones down to 320 px wide.
- It loads 237 KB of compressed script; the login page loads 194 KB.
- Not tested: a real slow phone, and reduce motion on the invoice working screen and in `agent-stages.tsx`.
- Known older issue: some code-choice buttons (`result-card.tsx`, `decision-map.tsx`) have hidden labels that do not match their visible text.

## 2. References for the redesign

| Reference | What it does | Built with |
|---|---|---|
| [gsap_cocktails](https://github.com/adrianhajdin/gsap_cocktails) | Huge title whose letters rise one by one; a video that moves with the scroll; an image that opens through a mask | GSAP |
| [gsap_macbook_landing](https://github.com/adrianhajdin/gsap_macbook_landing) | A pinned 3D laptop that turns while feature texts appear; a mask that opens onto text; images that spread out on scroll | GSAP, Three.js |
| [3d-portfolio](https://github.com/adrianhajdin/3d-portfolio) | 3D room in the hero, falling particles, counting numbers, cards that glow toward the mouse | GSAP, Three.js |
| `~/Downloads/assets & ref` | Six recordings of the Rockstar GTA VI site, and artwork for a "Grand Theft Developer" portfolio | (recordings and images) |

- The repos' main animation code and the asset notes have been read. **The videos have not been watched yet**; still frames were only extracted.
- No licence file was found in the three repos, so take the ideas, not their code or images.
- The Downloads artwork (supercars, Miami) does not suit a customs tool. Its notes say it is AI-generated and that some pictures show real company logos.
- Its fonts are the Latin subset only, so they cannot show Mongolian text.

## 3. If the redesign continues

1. Look at the video frames, then choose one main idea that fits customs work.
2. Decide the library: GSAP (3.15.1, not installed) suits long scroll scenes; `motion` is already installed. Three.js (0.188.0, not installed) only if the idea needs real 3D.
3. Keep: Mongolian text, light and dark themes, reduce motion, phones from 320 px, and the measured accuracy with its explanation.
4. Run the tests, lint, build and browser checks again.

## 4. Before deploying

Run `docs/supabase_v4_shipments.sql` and `docs/supabase_v6_demo_requests.sql` in Supabase first.
