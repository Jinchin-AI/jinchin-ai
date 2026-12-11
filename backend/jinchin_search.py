"""БТКУС 6 оронтой код хайгч (dual EN + MN fine-tuned e5 + gaali.mn metadata)."""
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sentence_transformers import SentenceTransformer
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

CYRILLIC_RE = re.compile(r"[\u0400-\u04FF]")


def national_codes(nat):
    """8-digit codes only. gaali.mn also lists 7-digit group headers (e.g. 0205001 "Адууны мах"
    above 02050011, 02050012): they cannot be declared, so they become a `group` label."""
    groups = {n["code"]: n.get("mn", "") for n in nat if len(n["code"]) == 7}
    out = []
    for n in nat:
        if len(n["code"]) != 8:
            continue
        g = groups.get(n["code"][:7])
        out.append({**n, "group": g, "mn": f"{g} › {n.get('mn', '')}"} if g else n)
    return out


def _tok(s):
    return [w for w in re.findall(r"[a-z0-9]+", str(s).lower()) if w not in ENGLISH_STOP_WORDS]


class Searcher:
    def __init__(self, model, passages_csv, emb_npy=None, device=None, hybrid=False,
                 emb_mn_npy=None, gaali_meta_json=None):
        df = pd.read_csv(passages_csv, dtype=str)
        self.codes, self.texts = df["hs6"].tolist(), df["text"].tolist()
        self.pos = {c: i for i, c in enumerate(self.codes)}
        self.meta = {}
        if gaali_meta_json and Path(gaali_meta_json).exists():
            self.meta = json.loads(Path(gaali_meta_json).read_text(encoding="utf-8"))
        self.texts_mn = [self.meta.get(c, {}).get("mn", "") or t for c, t in zip(self.codes, self.texts)]

        self.model = SentenceTransformer(model, device=device)
        self.P = self._load_or_encode(self.texts, emb_npy)
        self.P_mn = self._load_or_encode(self.texts_mn, emb_mn_npy) if (emb_mn_npy or self.meta) else None

        self.bm25 = None
        if hybrid:
            from rank_bm25 import BM25Okapi
            self.bm25 = BM25Okapi([_tok(t) for t in self.texts])

    def _load_or_encode(self, texts, emb_npy):
        if emb_npy and Path(emb_npy).exists():
            P = np.load(emb_npy)
        else:
            P = self.model.encode(["passage: " + t for t in texts], batch_size=64, normalize_embeddings=True)
            if emb_npy:
                try:
                    np.save(emb_npy, P)
                except OSError:
                    pass
        if P.shape[0] != len(self.codes):
            raise ValueError("Embedding ба кодын жагсаалтын тоо таарахгүй байна.")
        return P

    def search_batch(self, texts, k=15, depth=100, rrf_k=60):
        Q = self.model.encode(["query: " + t for t in texts], batch_size=32, normalize_embeddings=True)
        S_en = Q @ self.P.T
        S_mn = (Q @ self.P_mn.T) if self.P_mn is not None else None

        out = []
        for idx, text in enumerate(texts):
            if S_mn is not None:
                w_en = 0.35 if CYRILLIC_RE.search(text) else 0.90
                sims = w_en * S_en[idx] + (1.0 - w_en) * S_mn[idx]
            else:
                sims = S_en[idx]

            dense = np.argsort(-sims)[:depth]
            top = dense[:k]
            if self.bm25 is not None:
                lists = [dense]
                b = self.bm25.get_scores(_tok(text))
                if b.max() > 0:
                    lists.append(np.argsort(-b)[:depth])
                score = {}
                for lst in lists:
                    for r, i in enumerate(lst, start=1):
                        score[i] = score.get(i, 0) + 1 / (rrf_k + r)
                top = sorted(score, key=score.get, reverse=True)[:k]

            row = []
            for r, i in enumerate(top, start=1):
                hs6 = self.codes[i]
                m = self.meta.get(hs6)
                item = {"rank": r, "hs6": hs6, "text": self.texts[i], "similarity": round(float(sims[i]), 4)}
                if m:
                    item["text_mn"] = m.get("mn", "")
                    item["nat_codes"] = national_codes(m.get("nat", []))
                row.append(item)
            out.append(row)
        return out

    def info(self, hs6):
        """Candidate-shaped entry for one 6-digit code, or None."""
        i = self.pos.get(hs6)
        if i is None:
            return None
        item = {"rank": 0, "hs6": hs6, "text": self.texts[i], "similarity": 0.0}
        m = self.meta.get(hs6)
        if m:
            item["text_mn"] = m.get("mn", "")
            item["nat_codes"] = national_codes(m.get("nat", []))
        return item

    def search(self, text, k=15, **kw):
        return self.search_batch([text], k=k, **kw)[0]
