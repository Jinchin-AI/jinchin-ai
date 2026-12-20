"""GIR 1-6 агентын модуль: e5_jinchin_ft_v3 + gaali.mn бүлгийн тайлбар + Gemini."""
import hashlib
import http.client
import inspect
import json
import os
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

try:
    from .facts import missing_fact
    from .query import clean_query
except ImportError:
    from facts import missing_fact
    from query import clean_query

CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
FOREIGN_RE = re.compile(r"[\u0400-\u04FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]")  # Cyrillic, Chinese, Japanese, Korean
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
RETRY_CODES = {429, 500, 502, 503, 504}
NOTE_CHARS = 900  # per chapter; the same excerpt is returned as `notes_used` for the broker to check

SYSTEM_PROMPT = """You are Жинчин AI, a Mongolian customs БТКУС (HS 2022) classification agent.
A licensed customs broker makes the final legal decision; you provide grounded recommendations.

HARD RULES:
1. Choose ONLY from the provided CANDIDATES list (6-digit codes). Never invent codes.
2. Similarity scores are retrieval hints only. Decide using official tariff text, gaali.mn Chapter Notes, and GIR 1-6 in order:
   - GIR 1: terms of headings and Chapter Notes.
   - GIR 2(a)/(b): incomplete/unassembled articles; mixtures.
   - GIR 3(a)/(b)/(c): most specific heading, essential character, last in numerical order.
   - GIR 6: compare subheadings at the same level; choose "Other" only after ruling out specific subheadings.
3. If essential classification info is missing (e.g., knitted vs woven for apparel, material, composition %, whole vs cuts, intended use) so two different chapters/headings/subheadings compete:
   - Still pick the single best candidate from the list as provisional `code`,
   - Set `confidence` below 0.65 (e.g., 0.45-0.60),
   - Write a short, natural Mongolian `clarifying_question` (1 crisp question a real Mongolian customs broker would ask, e.g. "Сүлжмэл цамц уу, эсвэл нэхмэл оёмол цамц уу?" — NO English words in parentheses like "(knitted)" or "(woven)"),
   - Provide 2-3 short clickable Mongolian options in `quick_replies` (e.g. ["Сүлжмэл", "Нэхмэл оёмол"]).
4. If NONE of the candidates accurately matches the product (or a more specific 6-digit subheading under a heading is missing) and Retry is allowed, look up the official catalog instead of settling for a poor fit:
   - `lookup_headings`: list of 1-2 official 4-digit HS headings (e.g. ["0814"] or ["3924", "8516"]) to fetch ALL verified 6-digit subheadings and their official gaali.mn Chapter Notes.
   - `retry_query`: optional concise 3-8 word English customs query to search the vector index again.
   You may set `lookup_headings`, `retry_query`, or both. If a candidate already fits accurately, leave `lookup_headings` as [] and `retry_query` as "".
5. GROUNDING: Product facts come ONLY from the `Original` line of PRODUCT. `Translation` was written by a
   machine; take no fact from it that `Original` does not state. A brand or model name tells you
   what the product is (iPhone = smartphone), but not its material, battery chemistry or composition. Never add
   material, construction, use or other product facts that `Original` does not state; if the choice rests on an
   assumption, say so in `reason` ("... гэж үзвэл") and ask a `clarifying_question`. Cite a Chapter Note
   only if its text appears in the OFFICIAL MONGOLIAN CHAPTER NOTES section below; otherwise cite the heading text.
6. Write `reason` in natural, concise Mongolian (2 sentences max) using official Mongolian БТКУС terminology:
   - Use "бүлэг" (chapter), "зүйл" (4-digit heading, e.g. 85.17 зүйл), "дэд зүйл" (6-digit subheading, e.g. 8517.13 дэд зүйл).
   - NEVER use Russian/calque words like "позиц", "дэд позиц", "дугаар зүйл", or "заалтын дагуу".
   - NEVER start with robotic fillers like "Энэхүү бараа нь..." or end with "...болно."
   - State directly why the code matches, which GIR rule applies, and why the closest alternative was ruled out.

Return ONLY valid JSON matching this exact schema:
{
  "code": "6-digit string from CANDIDATES",
  "reason": "Natural Mongolian explanation (2 sentences max)",
  "gir_rule": "e.g. GIR 1, GIR 6",
  "confidence": 0.0 to 1.0 float,
  "clarifying_question": "short natural Mongolian question or empty string",
  "quick_replies": ["2-3 short Mongolian options if clarifying_question is non-empty, else []"],
  "lookup_headings": ["optional 1-2 four-digit headings if the right code is missing, else []"],
  "retry_query": "optional English customs query if none of the candidates fit, else empty string"
}"""

WORDING_PROMPT = """Describe this invoice line the way the Harmonized System (HS) tariff itself names such goods, in English, at most 20 words.
First the tariff's own term for the goods, then a semicolon and the everyday name. Examples:
instant coffee -> Extracts, essences and concentrates of coffee; instant coffee
petrol RON 95 -> Petroleum oils, light oils and preparations; motor gasoline
iPhone 15 Pro 256GB -> Telephone sets, smartphones for cellular networks; smartphone
baby diapers -> Sanitary towels, napkins and napkin liners for babies; diapers
Replace brand and model names with the kind of product they are. Keep stated material, composition, knitted/woven, \
state (fresh, dried, frozen), power, capacity and age. Leave out packing, quantities and marketing words. \
Do not add facts that are not stated. Reply with the description only.

Invoice line: """

NAT_PROMPT = """The product below is classified under 6-digit code {hs6}. Mongolia splits that code into these 8-digit codes:
{codes}

PRODUCT LINE: {line}

Which 8-digit code does the line itself decide?
- Choose only from what the line says. `basis` is the exact word or words of the line that decide it, copied as written.
- When one code names a specific kind and the line clearly names a different kind, choose the "Бусад" (other) code; `basis` is then the kind the line names.
- When the line does not say enough (the general name only, or no season, state, use or strength), return empty strings. Never guess.

Return ONLY JSON: {{"code": "8-digit code or empty", "basis": "words copied from the line or empty"}}"""

TARIFF_EDITION = os.getenv("JINCHIN_TARIFF_EDITION", "HS 2022 / БТКУС (gaali.mn)")


def score_confidence(llm_conf, chosen, initial_candidates, verified, clarify, self_check=None, top=None, line_rank=None, wording_rank=None):
    """Confidence from observable signals, capped by the LLM's own estimate.

    The LLM alone says 0.95-0.98 for almost everything, so each signal that something is
    off lowers the ceiling. The caps are hand-set, not calibrated on a labelled set yet.
    `top`: the search's own first code, when it is not the first of `initial_candidates`.
    `line_rank`, `wording_rank`: place of the chosen code in the search with the line itself and with the tariff's words.
    """
    top = top or (initial_candidates[0]["hs6"] if initial_candidates else None)
    rank = next((c["rank"] for c in initial_candidates if c["hs6"] == chosen), None)
    sims = [c.get("similarity", 0.0) for c in initial_candidates[:2]]
    signals = {
        "llm": llm_conf,
        "search_rank": rank,  # None: found only after a heading lookup or re-search
        "agrees_with_search": chosen == top,
        "same_heading_as_search": bool(top) and chosen[:4] == top[:4],
        "search_margin": round(sims[0] - sims[1], 3) if len(sims) == 2 else None,
        "line_rank": line_rank,
        "wording_rank": wording_rank,
        "asked_question": bool(clarify),
        "in_candidates": verified,
        "self_check": self_check,  # None: not run; True/False: a 2nd run picked the same code
    }
    caps = [1.0]
    if not verified:
        caps.append(0.45)
    if clarify:
        caps.append(0.55)
    if self_check is False:
        caps.append(0.6)
    # Near the top of both searches: right 13 times in 14, like the rows that start in the same heading.
    near = (line_rank or 99) <= 3 and (wording_rank or 99) <= 2
    if rank is None:
        caps.append(0.75)
    elif not signals["same_heading_as_search"] and not near:
        caps.append(0.85)
    elif not signals["agrees_with_search"]:
        caps.append(0.92)
    return round(min([llm_conf] + caps), 2), signals


# Saved with every decision so an approval can be traced to the exact prompts and confidence rule.
PROMPT_VERSION = "gir-" + hashlib.sha256(
    "".join((SYSTEM_PROMPT, WORDING_PROMPT, NAT_PROMPT, inspect.getsource(score_confidence).replace("\r\n", "\n"))).encode("utf-8")
).hexdigest()[:8]


def _gemini_json(api_key, model, user_text, system_text=None, json_mode=True, timeout=25, thinking=0, temperature=0.0):
    body = {
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": {"temperature": temperature},
    }
    if thinking is not None:  # the lite models refuse this setting
        body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": thinking}
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    if system_text:
        body["systemInstruction"] = {"parts": [{"text": system_text}]}
    url = GEMINI_URL.format(model=model)
    payload = json.dumps(body).encode("utf-8")
    last_err = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                url, data=payload, headers={"Content-Type": "application/json", "x-goog-api-key": api_key}, method="POST"
            )
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read().decode("utf-8"))
            parts = data["candidates"][0]["content"]["parts"]
            text = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            if not json_mode:
                return text
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.S)
            return json.loads(text)
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code not in RETRY_CODES or attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))
        except (OSError, http.client.HTTPException) as e:  # URLError, timeouts, dropped connections
            last_err = e
            if attempt == 2:
                raise
            time.sleep(1.5 * (attempt + 1))
    raise last_err


class GIRAgent:
    def __init__(self, searcher, chapter_notes=None, api_key=None, model=None):
        self.searcher = searcher
        self.notes = chapter_notes or {}
        self.api_key = api_key or os.getenv("JINCHIN_LLM_API_KEY") or os.getenv("GEMINI_API_KEY")
        self.model = model or os.getenv("JINCHIN_LLM_MODEL", "gemini-3.8-flash")
        # For the search wording only: as good for the shortlist as the main model, in 0.6 s instead of 2.2 s.
        self.fast_model = os.getenv("JINCHIN_LLM_FAST_MODEL", "gemini-3.5-flash-lite")
        self.thinking = int(os.getenv("JINCHIN_LLM_THINKING", "0"))
        # Optional 2nd decision at a higher temperature; doubles LLM cost, so off by default.
        self.self_check = os.getenv("JINCHIN_SELF_CHECK", "0") == "1"
        self.by_heading = {}
        for c, t in zip(searcher.codes, searcher.texts):
            self.by_heading.setdefault(c[:4], []).append((c, t))

    @property
    def enabled(self):
        return bool(self.api_key)

    def _wording(self, text):
        """The line in the tariff's own words, in English whatever its language. They are closer to the codes' texts."""
        for model, thinking in ((self.fast_model, None), (self.model, 0)):
            try:
                out = _gemini_json(self.api_key, model, WORDING_PROMPT + text, json_mode=False, timeout=10, thinking=thinking)
                return re.sub(r"\s+", " ", out).strip(" .\"'«»")[:300]
            except urllib.error.HTTPError as e:
                if e.code not in (400, 404):  # only a refused model is worth a second try
                    break
            except (OSError, http.client.HTTPException, KeyError, ValueError):
                break
        return ""  # search with the line itself

    def _merge_candidates(self, base_cands, extra_cands, k):
        # Fuse by rank (RRF) so cross-lingual cosine scale differences cannot evict native-script hits.
        score, best = {}, {}
        for lst in (base_cands, extra_cands):
            for r, c in enumerate(lst, start=1):
                hs6 = c["hs6"]
                score[hs6] = score.get(hs6, 0.0) + 1.0 / (12 + r)
                if hs6 not in best or c["similarity"] > best[hs6]["similarity"]:
                    best[hs6] = c
        order = sorted(best, key=lambda h: (score[h], best[h]["similarity"]), reverse=True)[:k]
        return [dict(best[h], rank=i) for i, h in enumerate(order, start=1)]

    def _lookup_headings(self, raw_headings):
        headings, found, seen = [], [], set()
        for raw in (raw_headings or [])[:3]:
            h4 = re.sub(r"\D", "", str(raw or ""))[:4]
            if len(h4) != 4 or h4 in headings or h4 not in self.by_heading:
                continue
            headings.append(h4)
            for hs6, _ in self.by_heading[h4]:
                if hs6 in seen:
                    continue
                info = self.searcher.info(hs6)
                if info:
                    seen.add(hs6)
                    found.append(info)
            if len(headings) >= 2:
                break
        return headings, found

    def _combine_retry_pool(self, base_cands, heading_cands, retry_cands, max_total=45):
        # Always keep every original base candidate + full looked-up heading(s); fill remaining slots with retry_cands.
        merged, seen = [], set()
        for lst in (base_cands, heading_cands):
            for c in lst:
                hs6 = c["hs6"]
                if hs6 not in seen:
                    seen.add(hs6)
                    merged.append(c)
        for c in retry_cands:
            if len(merged) >= max_total:
                break
            hs6 = c["hs6"]
            if hs6 not in seen:
                seen.add(hs6)
                merged.append(c)
        return [dict(c, rank=i) for i, c in enumerate(merged, start=1)]

    def _build_prompt(self, description, translation, candidates, allow_retry, priority_chapters=None):
        ch_order = list(priority_chapters or []) + [c["hs6"][:2] for c in candidates[:6]]
        top_chapters = list(dict.fromkeys(ch for ch in ch_order if ch))[:3]
        notes_blocks = []
        for ch in top_chapters:
            note = self.notes.get(ch)
            if note:
                notes_blocks.append(f"Chapter {ch} (gaali.mn):\n{note[:NOTE_CHARS]}")

        top_h4 = candidates[0]["hs6"][:4] if candidates else ""
        cand_set = {c["hs6"] for c in candidates}
        siblings = [
            f"  {c}: {t.split(' > ')[-1]}"
            for c, t in self.by_heading.get(top_h4, [])
            if c not in cand_set
        ][:8]

        cand_lines = []
        for c in candidates:
            mn = c.get("text_mn") or ""
            mn_part = f" | MN: {mn}" if mn else ""
            sim_part = f"sim {c['similarity']:.2f}" if c.get("similarity", 0) > 0 else "catalog lookup"
            cand_lines.append(f"{c['rank']}. {c['hs6']} ({sim_part}) — EN: {c['text']}{mn_part}")

        sections = [
            f"## PRODUCT\nOriginal: {description}"
            + (f"\nTranslation: {translation}" if translation else ""),
            "## CANDIDATES (choose ONLY from these 6-digit codes)\n" + "\n".join(cand_lines),
        ]
        if siblings:
            sections.append(f"## OTHER SIBLING CODES IN HEADING {top_h4} (for context)\n" + "\n".join(siblings))
        if notes_blocks:
            sections.append("## OFFICIAL MONGOLIAN CHAPTER NOTES (gaali.mn)\n" + "\n\n".join(notes_blocks))
        sections.append(f"Retry allowed: {'yes' if allow_retry else 'no'}")
        return "\n\n".join(sections), top_chapters

    def _decide(self, prompt, temperature=0.0):
        timeout = 60 if self.thinking else 25
        res = _gemini_json(self.api_key, self.model, prompt, system_text=SYSTEM_PROMPT,
                           timeout=timeout, thinking=self.thinking, temperature=temperature)
        if not isinstance(res, dict):  # a list here used to fail the whole request, not only this line
            raise ValueError("LLM reply is not an object")
        return res

    def _pick_national(self, line, hs6, nats):
        """(8-digit code, the words it rests on) when the words of the line decide between several codes, else None.

        Codes split only by numbers (year, engine size, strength) are left to the website, which compares them exactly.
        """
        def leaf(n):
            return n["mn"].split(" › ")[-1]
        if len(nats) < 2 or all(re.search(r"\d", leaf(n)) or leaf(n).startswith("Бусад") for n in nats):
            return None
        codes = "\n".join(f"{n['code']}: {n['mn']} | {n.get('en') or ''}" for n in nats)
        try:
            res = _gemini_json(self.api_key, self.model, NAT_PROMPT.format(hs6=hs6, codes=codes, line=line), timeout=15)
            code, basis = str(res.get("code") or ""), re.sub(r"\s+", " ", str(res.get("basis") or "")).strip()
        except (OSError, http.client.HTTPException, KeyError, ValueError, AttributeError):
            return None  # the broker picks, as before
        said = basis.lower() in re.sub(r"\s+", " ", line).lower()
        return (code, basis) if basis and said and code in {n["code"] for n in nats} else None

    def _self_check(self, prompt, code):
        try:
            again = self._decide(prompt, temperature=0.7)
        except (OSError, http.client.HTTPException, KeyError, ValueError):
            return None
        return re.sub(r"\D", "", str(again.get("code") or ""))[:6] == code

    def audit(self):
        return {"model": self.model if self.enabled else None, "prompt_version": PROMPT_VERSION,
                "tariff_edition": TARIFF_EDITION}

    def _fallback(self, candidates, steps=None, note=None):
        top = candidates[0]
        out = {
            "code": top["hs6"],
            "code_text": top["text"],
            "reason": note or "Хайлтаар олдсон хамгийн ойр код. Зуучлагч шалгана.",
            "gir_rule": None,
            "confidence": None,
            "needs_review": True,
            "decided_by": "retrieval",
            "candidates": candidates,
            **self.audit(),
        }
        if "text_mn" in top:
            out["code_text_mn"] = top["text_mn"]
        if "nat_codes" in top:
            out["nat_codes"] = top["nat_codes"]
        if steps:
            out["steps"] = steps
        return out

    def classify_one(self, description, initial_candidates, k=15):
        if not self.enabled:
            return self._fallback(initial_candidates)

        steps = []
        candidates = list(initial_candidates)

        try:
            # 1. Search again in the tariff's own words, and fuse the two lists
            cyrillic = bool(CYRILLIC_RE.search(description))
            wording, by_wording = self._wording(description), []
            if wording.lower() not in ("", description.lower(), clean_query(description).lower()):
                steps.append({"tool": "translate" if FOREIGN_RE.search(description) else "wording", "summary": f"«{wording}»"})
                by_wording = self.searcher.search(wording, k=k)
                candidates = self._merge_candidates(candidates, by_wording, k=k + 5)
            # The LLM wrote the wording, so agreeing with it proves little: on 60 marketplace titles that
            # rule made 8 wrong codes ready instead of 3. A translation did not have this problem.
            top = candidates[0]["hs6"] if cyrillic else initial_candidates[0]["hs6"]

            steps.append({
                "tool": "search_btkus",
                "summary": f"5,613 кодоос хамгийн ойр {len(candidates)} кодыг ялгасан",
            })

            # 2. First GIR decision pass (with gaali.mn chapter notes)
            first_pool = list(candidates)  # what search gave the LLM, before any lookup or re-search
            # The LLM reads an English line itself; only a translation is worth showing to it.
            shown = wording if FOREIGN_RE.search(description) else None
            prompt, chs = self._build_prompt(description, shown, candidates, allow_retry=True)
            noted = [ch for ch in chs if self.notes.get(ch)]
            if noted:
                steps.append({
                    "tool": "gaali_notes",
                    "summary": f"{', '.join(noted)}-р бүлгийн тайлбарыг уншсан",
                })
            res = self._decide(prompt)

            # 3. Self-correction: verified catalog heading lookup and/or vector re-search
            raw_headings = res.get("lookup_headings")
            if isinstance(raw_headings, str):
                raw_headings = [raw_headings]
            valid_headings, heading_cands = self._lookup_headings(raw_headings)
            retry_q = str(res.get("retry_query") or "").strip()
            retry_cands = self.searcher.search(retry_q, k=k) if retry_q else []

            if heading_cands or retry_cands:
                if valid_headings:
                    h_fmt = ", ".join(f"{h[:2]}.{h[2:]}" for h in valid_headings)
                    steps.append({
                        "tool": "lookup_heading",
                        "summary": f"{h_fmt} зүйлийн {len(heading_cands)} дэд зүйлийг нэмж харсан",
                    })
                if retry_cands:
                    steps.append({"tool": "re_search", "summary": f"Өөр түлхүүр үгээр хайсан («{retry_q}»)"})
                candidates = self._combine_retry_pool(candidates, heading_cands, retry_cands)
                priority_chs = [h[:2] for h in valid_headings] + [c["hs6"][:2] for c in retry_cands[:3]]
                prompt2, chs = self._build_prompt(
                    description, shown, candidates, allow_retry=False, priority_chapters=priority_chs
                )
                res = self._decide(prompt2)
                prompt = prompt2

            # 4. Ground & verify chosen code strictly against retrieved candidates
            cand_by_code = {c["hs6"]: c for c in candidates}
            raw_code = re.sub(r"\D", "", str(res.get("code") or ""))[:6]
            verified = raw_code in cand_by_code
            chosen = cand_by_code[raw_code] if verified else candidates[0]

            llm_conf = res.get("confidence")
            try:
                llm_conf = max(0.0, min(1.0, round(float(llm_conf), 2)))
            except (TypeError, ValueError):
                llm_conf = 0.5

            gir = str(res.get("gir_rule") or "").strip() or None
            reason = str(res.get("reason") or "").strip() or "Ангиллын дүрмийн дагуу сонгосон."
            if not verified:
                reason += " (AI-ийн нэрлэсэн код жагсаалтад байгаагүй тул хамгийн ойр кодыг сонгосон.)"

            clarify = str(res.get("clarifying_question") or "").strip() or None
            quick = [str(x).strip() for x in (res.get("quick_replies") or []) if str(x).strip()][:4]
            assumed = missing_fact(description, chosen["hs6"])
            if assumed and not clarify:
                note, clarify, quick = assumed
                reason = f"{reason} {note}"
            if not clarify:
                quick = []

            check = self._self_check(prompt, chosen["hs6"]) if self.self_check else None
            line_rank, wording_rank = (
                next((i for i, c in enumerate(cands, start=1) if c["hs6"] == chosen["hs6"]), None) for cands in (initial_candidates, by_wording)
            )
            conf, signals = score_confidence(llm_conf, chosen["hs6"], first_pool, verified, clarify, check, top, line_rank, wording_rank)

            fmt_code = f"{chosen['hs6'][:4]}.{chosen['hs6'][4:]}" if len(chosen["hs6"]) == 6 else chosen["hs6"]
            steps.append({
                "tool": "gir_decide",
                "summary": f"{fmt_code} · {gir or 'GIR'}",
            })

            out = {
                "code": chosen["hs6"],
                "code_text": chosen["text"],
                "reason": reason,
                "gir_rule": gir,
                "notes_used": [{"chapter": ch, "excerpt": self.notes[ch][:NOTE_CHARS]} for ch in chs if self.notes.get(ch)],
                "confidence": conf,
                "llm_confidence": llm_conf,
                "confidence_signals": signals,
                "needs_review": bool(conf < 0.70 or clarify),
                "decided_by": "agent",
                "search_top": initial_candidates[0]["hs6"] if initial_candidates else None,
                "steps": steps,
                "candidates": candidates,
                **self.audit(),
            }
            if "text_mn" in chosen:
                out["code_text_mn"] = chosen["text_mn"]
            if "nat_codes" in chosen:
                out["nat_codes"] = chosen["nat_codes"]
                national = self._pick_national(description, chosen["hs6"], chosen["nat_codes"])
                if national:
                    out["nat_code"], out["nat_basis"] = national
            if clarify:
                out["clarifying_question"] = clarify
                if quick:
                    out["quick_replies"] = quick
            return out
        except (OSError, http.client.HTTPException, KeyError, ValueError):
            return self._fallback(candidates, steps=steps)

    def classify_batch(self, descriptions, initial_batches, k=15, max_workers=10):
        if not self.enabled or len(descriptions) == 0:
            return [self._fallback(c) for c in initial_batches]
        if len(descriptions) == 1:
            return [self.classify_one(descriptions[0], initial_batches[0], k=k)]
        with ThreadPoolExecutor(max_workers=min(max_workers, len(descriptions))) as ex:
            futs = [ex.submit(self.classify_one, d, c, k) for d, c in zip(descriptions, initial_batches)]
            return [f.result() for f in futs]
