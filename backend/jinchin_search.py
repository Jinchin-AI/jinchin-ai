"""Жинчин AI хайлт: барааны тайлбар -> БТКУС-ын 6 оронтой нэр дэвшигч кодууд.

Fine-tuned multilingual-e5 загвар (сонголтоор BM25-тай RRF hybrid).
Загвар ба 5,613 кодын embedding-ийг сервер асахад НЭГ удаа ачаална.
Дараа нь нэг мөр ~50 ms, 30 мөртэй нэхэмжлэх ~0.5 s (CPU, 2 thread).

    s = Searcher("e5_jinchin_ft", "outputs/hs6_passages.csv", "outputs/e5_ft_passages.npy")
    s.search("men's knitted cotton t-shirt", k=15)
    s.search_batch(["Ухаалаг гар утас", "portland cement"], k=15)
    # -> [{"rank": 1, "hs6": "610910", "text": "... > Of cotton", "similarity": 0.87}, ...]

Анхаар: embedding (.npy) нь яг ижил загвараар тооцогдсон байх ёстой. Загвараа дахин сургавал
training/run.py шинэ e5_ft_passages.npy гаргана. Хоёуланг нь хамт солино.
"""
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sentence_transformers import SentenceTransformer
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS


def _tok(s):
    return [w for w in re.findall(r"[a-z0-9]+", str(s).lower()) if w not in ENGLISH_STOP_WORDS]


class Searcher:
    def __init__(self, model, passages_csv, emb_npy=None, device=None, hybrid=False):
        """model: локал хавтас эсвэл Hugging Face Hub дээрх нэр.
        emb_npy байхгүй бол эхлэхдээ тооцоод (~1-2 мин CPU) тэр зам руу хадгална."""
        df = pd.read_csv(passages_csv, dtype=str)
        self.codes, self.texts = df["hs6"].tolist(), df["text"].tolist()
        self.model = SentenceTransformer(model, device=device)
        if emb_npy and Path(emb_npy).exists():
            self.P = np.load(emb_npy)
        else:
            self.P = self.model.encode(["passage: " + t for t in self.texts], batch_size=64,
                                       normalize_embeddings=True)
            if emb_npy:                       # дараагийн асалт хурдан болгох кэш
                try:
                    np.save(emb_npy, self.P)
                except OSError:
                    pass
        if self.P.shape[0] != len(self.codes):
            raise ValueError("Embedding ба кодын жагсаалтын тоо таарахгүй байна: .npy-г ижил загвараар дахин гаргана.")
        self.bm25 = None
        if hybrid:
            from rank_bm25 import BM25Okapi
            self.bm25 = BM25Okapi([_tok(t) for t in self.texts])

    def search_batch(self, texts, k=15, depth=100, rrf_k=60):
        """Олон мөрийг нэг дор хайна (нэхэмжлэхийн бүх мөр). Мөр бүрт k нэр дэвшигч."""
        Q = self.model.encode(["query: " + t for t in texts], batch_size=32, normalize_embeddings=True)
        S = Q @ self.P.T                      # cosine similarity: (мөрийн тоо x 5,613)
        out = []
        for text, sims in zip(texts, S):
            dense = np.argsort(-sims)[:depth]
            top = dense[:k]
            if self.bm25 is not None:
                lists = [dense]
                b = self.bm25.get_scores(_tok(text))
                if b.max() > 0:               # монгол (кирилл) тайлбарт BM25 үг олохгүй
                    lists.append(np.argsort(-b)[:depth])
                score = {}
                for lst in lists:
                    for r, i in enumerate(lst, start=1):
                        score[i] = score.get(i, 0) + 1 / (rrf_k + r)
                top = sorted(score, key=score.get, reverse=True)[:k]
            out.append([{"rank": r, "hs6": self.codes[i], "text": self.texts[i],
                         "similarity": round(float(sims[i]), 4)} for r, i in enumerate(top, start=1)])
        return out

    def search(self, text, k=15, **kw):
        return self.search_batch([text], k=k, **kw)[0]
