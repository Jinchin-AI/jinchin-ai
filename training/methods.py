"""Хайлтын аргууд ба үнэлгээ.

Арга бүр тайлбаруудын жагсаалт авч, мөр бүрт ойроос нь эрэмбэлсэн (хамгийн ихдээ 100) кодын жагсаалт буцаана:
    TfidfLR   TF-IDF + Logistic Regression: сургалтын шийдвэрүүдээс кодыг шууд таамаглах classifier
    BM25      кодын текстээс түлхүүр үгээр хайх (зөвхөн англи үг таньдаг)
    E5        embedding загвараар утгаар хайх (англи, монгол)
    rrf       хоёр аргын эрэмбийг Reciprocal Rank Fusion-оор нэгтгэх (hybrid)
"""
import re

import numpy as np
from rank_bm25 import BM25Okapi
from sentence_transformers import SentenceTransformer
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.linear_model import SGDClassifier

DEPTH = 100


def evaluate(ranked, gold, k=15):
    """Top-k = зөв код эхний k-д байгаа хувь. Recall@15 = агентын дээд хязгаар.
    2-digit / 4-digit = эхний таамгийн бүлэг / дэд бүлэг зөв эсэх."""
    pos = np.array([r.index(g) + 1 if g in r[:k] else k + 1 for r, g in zip(ranked, gold)])
    first = [r[0] if len(r) else "" for r in ranked]
    return {"n": len(gold),
            "Top-1": float((pos <= 1).mean()), "Top-3": float((pos <= 3).mean()),
            "Top-10": float((pos <= 10).mean()), "Recall@15": float((pos <= 15).mean()),
            "2-digit": float(np.mean([f[:2] == g[:2] for f, g in zip(first, gold)])),
            "4-digit": float(np.mean([f[:4] == g[:4] for f, g in zip(first, gold)]))}


def rrf(lists_a, lists_b, k=60):
    """Reciprocal Rank Fusion: код бүрийн оноо = Σ 1 / (k + байр). Хоёуланд өндөр байртай код дээшилнэ."""
    out = []
    for a, b in zip(lists_a, lists_b):
        score = {}
        for lst in (a, b):
            for r, c in enumerate(lst[:DEPTH], start=1):
                score[c] = score.get(c, 0) + 1 / (k + r)
        out.append(sorted(score, key=score.get, reverse=True)[:DEPTH])
    return out


class TfidfLR:
    def __init__(self, descriptions, codes):
        self.vec = TfidfVectorizer(ngram_range=(1, 2), min_df=2, max_features=30000, sublinear_tf=True)
        self.clf = SGDClassifier(loss="log_loss", alpha=1e-5, max_iter=15, tol=1e-3, n_jobs=-1, random_state=0)
        self.clf.fit(self.vec.fit_transform(descriptions), codes)

    def __call__(self, queries):
        S = self.clf.decision_function(self.vec.transform(queries))
        return [list(self.clf.classes_[row]) for row in np.argsort(-S, axis=1)[:, :DEPTH]]


def tokens(s):
    return [w for w in re.findall(r"[a-z0-9]+", str(s).lower()) if w not in ENGLISH_STOP_WORDS]


class BM25:
    def __init__(self, codes, texts):
        self.codes = np.asarray(codes)
        self.bm25 = BM25Okapi([tokens(t) for t in texts])

    def __call__(self, queries):
        out = []
        for q in queries:
            s = self.bm25.get_scores(tokens(q))
            # Монгол (кирилл) тайлбарт таарах үг олдохгүй: хоосон жагсаалт, hybrid нь зөвхөн e5-д тулгуурлана
            out.append(list(self.codes[np.argsort(-s)[:DEPTH]]) if s.max() > 0 else [])
        return out


def load_e5(name_or_path, device):
    model = SentenceTransformer(name_or_path, device=device)
    model.max_seq_length = 256
    return model


class E5:
    """e5 загвар нь тайлбарт "query: ", кодын текстэд "passage: " угтвар шаарддаг."""

    def __init__(self, model, codes, texts):
        self.model, self.codes = model, np.asarray(codes)
        self.P = model.encode(["passage: " + t for t in texts], batch_size=64,
                              normalize_embeddings=True, show_progress_bar=True)

    def __call__(self, queries):
        Q = self.model.encode(["query: " + q for q in queries], batch_size=64, normalize_embeddings=True)
        return [list(self.codes[row]) for row in np.argsort(-(Q @ self.P.T), axis=1)[:, :DEPTH]]
