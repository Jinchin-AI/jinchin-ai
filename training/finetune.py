"""Монгол орчуулга, hard negative, e5 загварыг fine-tune хийх."""
import gc

import numpy as np
import pandas as pd
import torch

MT_NAME = "facebook/nllb-200-distilled-600M"   # Meta, CC-BY-NC-4.0 (арилжааны бус)
BASE_MODEL = "intfloat/multilingual-e5-base"


def translate_to_mongolian(*text_lists, device, batch_size=48):
    """Англи тайлбаруудыг NLLB-200-оор Халх монгол (кирилл) руу орчуулна. Гадны API ашиглахгүй.

    Жагсаалт бүрийг тусад нь орчуулж, ижил дарааллаар буцаана. Загварыг дараа нь санах ойгоос чөлөөлнө.
    """
    from transformers import AutoModelForSeq2SeqLM, AutoTokenizer
    from transformers.utils import logging as hf_logging

    hf_logging.set_verbosity_error()   # max_length/max_new_tokens-ийн хоосон анхааруулгыг нуух
    tok = AutoTokenizer.from_pretrained(MT_NAME, src_lang="eng_Latn")
    dtype = torch.float16 if device == "cuda" else torch.float32
    mt = AutoModelForSeq2SeqLM.from_pretrained(MT_NAME, torch_dtype=dtype).to(device).eval()
    mn_bos = tok.convert_tokens_to_ids("khk_Cyrl")

    def run(texts):
        order = np.argsort([len(t) for t in texts])      # ойролцоо урттайг нэг batch-д
        out = [""] * len(texts)
        for i in range(0, len(texts), batch_size):
            idx = order[i:i + batch_size]
            enc = tok([texts[j] for j in idx], return_tensors="pt", padding=True,
                      truncation=True, max_length=200).to(device)
            with torch.no_grad():
                gen = mt.generate(**enc, forced_bos_token_id=mn_bos, max_new_tokens=200, num_beams=2)
            for j, t in zip(idx, tok.batch_decode(gen, skip_special_tokens=True)):
                out[j] = t
        return out

    results = [run(list(texts)) for texts in text_lists]
    del mt
    gc.collect()
    if device == "cuda":
        torch.cuda.empty_cache()
    return results


def mine_hard_negatives(model, descriptions, gold, codes, P, device):
    """Мөр бүрт "хэцүү буруу" код олно: fine-tune хийгээгүй загварын эхний 10-д орсон,
    зөв кодоос өөр хамгийн дээд код. Загвар яг андуурдаг ялгаагаа (жишээ: хөвөн vs нийлэг утас) сурна."""
    codes = np.asarray(codes)
    Pt = torch.tensor(P, device=device)
    Q = model.encode(["query: " + d for d in descriptions], batch_size=128,
                     normalize_embeddings=True, convert_to_tensor=True)
    top10 = torch.cat([(Q[i:i + 2048] @ Pt.T).topk(10, dim=1).indices.cpu()
                       for i in range(0, len(Q), 2048)]).numpy()
    return [next(codes[j] for j in row if codes[j] != g) for g, row in zip(gold, top10)]


def training_rows(df, code_text):
    """Сургалтын мөр: anchor = тайлбар, positive = зөв кодын текст, negative = hard negative кодын текст."""
    return pd.DataFrame({"anchor": "query: " + df["description"],
                         "positive": "passage: " + df["hs6"].map(code_text),
                         "negative": "passage: " + df["neg_hs6"].map(code_text)})


def finetune(rows, val, codes, texts, *, epochs, batch, lr, seed, device, work_dir, mini_batch=None):
    """multilingual-e5-base-ийг MultipleNegativesRankingLoss-оор fine-tune хийнэ.

    Loss нь (тайлбар, зөв код)-ыг ойртуулж, hard negative ба batch-ийн бусад кодоос холдуулна.
    NO_DUPLICATES: нэг batch-д ижил текст давхардахгүй, "худал буруу" жишээ үүсэхгүй.
    mini_batch: batch-ийг жижиг хэсгээр тооцно (CachedMNRL, GradCache). Үр дүн нь бүтэн batch-тай
    ижил, GPU санах ой хэд дахин бага, хурд ~20% удаан.
    Epoch бүрийн дараа CROSS val дээр хэмжинэ. Буцаах: (загвар, log_history).
    """
    from datasets import Dataset
    from sentence_transformers import (SentenceTransformer, SentenceTransformerTrainer,
                                       SentenceTransformerTrainingArguments, losses)
    from sentence_transformers.evaluation import InformationRetrievalEvaluator
    from sentence_transformers.training_args import BatchSamplers

    train_ds = Dataset.from_pandas(rows, preserve_index=False).shuffle(seed=seed)
    val_ir = InformationRetrievalEvaluator(
        queries={f"q{i}": "query: " + d for i, d in enumerate(val["description"])},
        corpus={c: "passage: " + t for c, t in zip(codes, texts)},
        relevant_docs={f"q{i}": {g} for i, g in enumerate(val["hs6"])},
        accuracy_at_k=[1, 3, 10, 15], precision_recall_at_k=[15], mrr_at_k=[15], ndcg_at_k=[15], map_at_k=[15],
        batch_size=64, name="val")

    model = SentenceTransformer(BASE_MODEL, device=device)
    model.max_seq_length = 256
    steps = int(np.ceil(len(rows) / batch)) * epochs
    args = SentenceTransformerTrainingArguments(
        output_dir=work_dir, num_train_epochs=epochs, per_device_train_batch_size=batch,
        learning_rate=lr, warmup_steps=int(0.1 * steps), fp16=(device == "cuda"),
        batch_sampler=BatchSamplers.NO_DUPLICATES, eval_strategy="epoch", save_strategy="no",
        logging_steps=max(1, min(25, steps // 10)), report_to="none", seed=seed)
    loss = (losses.CachedMultipleNegativesRankingLoss(model, mini_batch_size=mini_batch) if mini_batch
            else losses.MultipleNegativesRankingLoss(model))
    trainer = SentenceTransformerTrainer(model=model, args=args, train_dataset=train_ds,
                                         loss=loss, evaluator=val_ir)
    trainer.train()
    return model, trainer.state.log_history
