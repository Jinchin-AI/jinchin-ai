"""GIR 1-6 агентын модуль: e5_jinchin_ft_v2 + gaali.mn бүлгийн тайлбар + Gemini."""
import http.client
import json
import os
import re
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")
GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}"
RETRY_CODES = {429, 500, 502, 503, 504}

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
4. If NONE of the candidates fits and a better English customs search query could find it (and retry is allowed), set `retry_query` to a concise 3-8 word English customs description. Otherwise leave `retry_query` empty "".
5. Write `reason` in natural, concise Mongolian (2 sentences max) using official Mongolian БТКУС terminology:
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
  "retry_query": "optional English customs query if none of the candidates fit, else empty string"
}"""


def _gemini_json(api_key, model, user_text, system_text=None, json_mode=True, timeout=25, thinking=0):
    body = {
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": {
            "temperature": 0.0,
            "thinkingConfig": {"thinkingBudget": thinking},
        },
    }
    if json_mode:
        body["generationConfig"]["responseMimeType"] = "application/json"
    if system_text:
        body["systemInstruction"] = {"parts": [{"text": system_text}]}
    url = GEMINI_URL.format(model=model, key=api_key)
    payload = json.dumps(body).encode("utf-8")
    last_err = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
            )
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read().decode("utf-8"))
            parts = data["candidates"][0]["content"]["parts"]
            text = "".join(p.get("text", "") for p in parts).strip()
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
        self.thinking = int(os.getenv("JINCHIN_LLM_THINKING", "1024"))  # token budget for the decision call
        self.by_heading = {}
        for c, t in zip(searcher.codes, searcher.texts):
            self.by_heading.setdefault(c[:4], []).append((c, t))

    @property
    def enabled(self):
        return bool(self.api_key)

    def _translate_en(self, text):
        prompt = (
            "Translate this product description into precise English customs/HS tariff terms "
            "(1 short phrase, no extra facts, no commentary):\n" + text
        )
        return _gemini_json(self.api_key, self.model, prompt, json_mode=False, timeout=15)

    def _merge_candidates(self, base_cands, extra_cands, k):
        seen = {}
        for c in base_cands:
            seen[c["hs6"]] = c
        for c in extra_cands:
            hs6 = c["hs6"]
            if hs6 not in seen or c["similarity"] > seen[hs6]["similarity"]:
                seen[hs6] = c
        merged = sorted(seen.values(), key=lambda x: x["similarity"], reverse=True)[:k]
        for i, c in enumerate(merged, start=1):
            c = dict(c)
            c["rank"] = i
            merged[i - 1] = c
        return merged

    def _build_prompt(self, description, query_en, candidates, allow_retry):
        top_chapters = list(dict.fromkeys(c["hs6"][:2] for c in candidates[:6]))[:3]
        notes_blocks = []
        for ch in top_chapters:
            note = self.notes.get(ch)
            if note:
                notes_blocks.append(f"Chapter {ch} (gaali.mn):\n{note[:900]}")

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
            cand_lines.append(f"{c['rank']}. {c['hs6']} (sim {c['similarity']:.2f}) — EN: {c['text']}{mn_part}")

        sections = [
            f"## PRODUCT\nOriginal: {description}"
            + (f"\nCustoms English: {query_en}" if query_en and query_en.lower() != description.lower() else ""),
            "## CANDIDATES (choose ONLY from these 6-digit codes)\n" + "\n".join(cand_lines),
        ]
        if siblings:
            sections.append(f"## OTHER SIBLING CODES IN HEADING {top_h4} (for context)\n" + "\n".join(siblings))
        if notes_blocks:
            sections.append("## OFFICIAL MONGOLIAN CHAPTER NOTES (gaali.mn)\n" + "\n\n".join(notes_blocks))
        sections.append(f"Retry allowed: {'yes' if allow_retry else 'no'}")
        return "\n\n".join(sections), top_chapters

    def _decide(self, prompt):
        timeout = 60 if self.thinking else 25
        return _gemini_json(self.api_key, self.model, prompt, system_text=SYSTEM_PROMPT,
                            timeout=timeout, thinking=self.thinking)

    def _fallback(self, candidates, steps=None, note=None):
        top = candidates[0]
        out = {
            "code": top["hs6"],
            "code_text": top["text"],
            "reason": note or "Хайлтын хамгийн ойр код. Зуучлагч шалгана.",
            "gir_rule": None,
            "confidence": None,
            "needs_review": True,
            "decided_by": "retrieval",
            "candidates": candidates,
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
        query_en = None

        try:
            # 1. Translate Cyrillic input to customs English for stronger cross-lingual recall
            if CYRILLIC_RE.search(description):
                query_en = self._translate_en(description)
                if query_en:
                    steps.append({"tool": "translate", "summary": f"«{query_en}»"})
                    en_cands = self.searcher.search(query_en, k=k)
                    candidates = self._merge_candidates(candidates, en_cands, k=k)

            steps.append({
                "tool": "search_btkus",
                "summary": f"5,613 кодоос ойролцоо {len(candidates)} код шүүсэн",
            })

            # 2. First GIR decision pass (with gaali.mn chapter notes)
            prompt, chs = self._build_prompt(description, query_en, candidates, allow_retry=True)
            if chs:
                steps.append({
                    "tool": "gaali_notes",
                    "summary": f"{', '.join(chs)}-р бүлгийн тайлбар шалгасан",
                })
            res = self._decide(prompt)

            # 3. Self-correction re-search if agent requested retry_query
            retry_q = str(res.get("retry_query") or "").strip()
            if retry_q:
                retry_cands = self.searcher.search(retry_q, k=k)
                candidates = self._merge_candidates(candidates, retry_cands, k=k)
                steps.append({"tool": "re_search", "summary": f"Түлхүүр үг өөрчилж дахин хайсан: {retry_q}"})
                prompt2, _ = self._build_prompt(description, retry_q, candidates, allow_retry=False)
                res = self._decide(prompt2)

            # 4. Ground & verify chosen code strictly against retrieved candidates
            cand_by_code = {c["hs6"]: c for c in candidates}
            raw_code = re.sub(r"\D", "", str(res.get("code") or ""))[:6]
            verified = raw_code in cand_by_code
            chosen = cand_by_code[raw_code] if verified else candidates[0]

            conf = res.get("confidence")
            try:
                conf = max(0.0, min(1.0, round(float(conf), 2)))
            except (TypeError, ValueError):
                conf = 0.5
            if not verified:
                conf = min(conf, 0.45)

            gir = str(res.get("gir_rule") or "").strip() or None
            reason = str(res.get("reason") or "").strip() or "Ангиллын дүрмийн дагуу сонгосон."
            if not verified:
                reason += " (Санал болгосон код жагсаалтад байгаагүй тул хамгийн ойр кодыг авлаа.)"

            clarify = str(res.get("clarifying_question") or "").strip() or None
            quick = [str(x).strip() for x in (res.get("quick_replies") or []) if str(x).strip()][:4]
            if not clarify:
                quick = []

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
                "confidence": conf,
                "needs_review": bool(conf < 0.70 or clarify),
                "decided_by": "agent",
                "search_top": initial_candidates[0]["hs6"] if initial_candidates else None,
                "steps": steps,
                "candidates": candidates,
            }
            if "text_mn" in chosen:
                out["code_text_mn"] = chosen["text_mn"]
            if "nat_codes" in chosen:
                out["nat_codes"] = chosen["nat_codes"]
            if clarify:
                out["clarifying_question"] = clarify
                if quick:
                    out["quick_replies"] = quick
            return out
        except (OSError, http.client.HTTPException, KeyError, ValueError):
            return self._fallback(candidates, steps=steps)

    def classify_batch(self, descriptions, initial_batches, k=15, max_workers=6):
        if not self.enabled or len(descriptions) == 0:
            return [self._fallback(c) for c in initial_batches]
        if len(descriptions) == 1:
            return [self.classify_one(descriptions[0], initial_batches[0], k=k)]
        with ThreadPoolExecutor(max_workers=min(max_workers, len(descriptions))) as ex:
            futs = [ex.submit(self.classify_one, d, c, k) for d, c in zip(descriptions, initial_batches)]
            return [f.result() for f in futs]
