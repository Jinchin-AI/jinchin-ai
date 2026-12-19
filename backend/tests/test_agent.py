"""Search wording and the agent's steps, with a fake LLM and a fake search. Run: python -m unittest discover backend/tests"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import agent  # noqa: E402
from query import clean_query  # noqa: E402


class CleanQuery(unittest.TestCase):
    def test_packing_and_quantities_go(self):
        for line, query in {
            "Fuji apple 10kg/ctn": "Fuji apple",
            "Fresh Fuji apples, 18 kg carton": "Fresh Fuji apples",
            "Apples (18 kg carton)": "Apples",
            "Nescafe instant coffee 200g jar, 12 jars per carton": "Nescafe instant coffee",
            "Canned beer 330ml x 24 cans": "Canned beer",
            "Orange juice 1L x 12 tetra pack": "Orange juice",
            "Puma men's cotton t-shirt, polybag, 50 pcs/ctn": "Puma men's cotton t-shirt",
            "Running shoes size 42, 12 pairs per carton": "Running shoes",
            "Unleaded gasoline RON 92, bulk": "Unleaded gasoline RON 92",
            "Портланд цемент, 50 кг уут": "Портланд цемент",
            "Алим, Фүжи, 18 кг хайрцагтай": "Алим, Фүжи",
        }.items():
            self.assertEqual(clean_query(line), query)

    def test_the_goods_stay(self):
        for line in (
            "Glass bottles 500 ml", "Plastic storage boxes with lids", "Paper bags", "Phone case, silicone", "Copper tubes 22 mm", "Cardboard boxes",
            "90% acrylic and 4% spandex", "pipe with sizes of 2\" and 1.5\" O.D.", "Шил, хөвүүлэх аргаар гаргасан", "polymer in bulk powder form",
            "Toyota Land Cruiser Prado 2.8L diesel passenger car, 2022", "LED light bulb, E27, 9W", "fabric weighing 200 g/m2", "50 kg", "",
        ):
            self.assertEqual(clean_query(line), line)



def cand(rank, hs6, text):
    return {"rank": rank, "hs6": hs6, "text": text, "similarity": 0.5, "nat_codes": []}


class FakeSearcher:
    codes, texts = ["850750", "850760", "851713", "900659"], ["NiMH", "Li-ion", "Smartphones", "Cameras"]

    def __init__(self):
        self.queries = []

    def search(self, text, k=15):
        self.queries.append(text)
        return [cand(1, "851713", "Smartphones")] if "martphone" in text else [cand(1, "850760", "Li-ion"), cand(2, "850750", "NiMH")]

    def info(self, hs6):
        return cand(0, hs6, hs6) if hs6 in self.codes else None


def run(line, first, *replies):
    """Classify one line. `replies`: the wording, then each decision. Returns the result and the prompts."""
    prompts, answers = [], list(replies)

    def fake(key, model, text, **kw):
        prompts.append(text)
        return answers.pop(0)

    searcher = FakeSearcher()
    with mock.patch.object(agent, "_gemini_json", fake):
        out = agent.GIRAgent(searcher, api_key="test").classify_batch([line], [first])[0]
    return out, prompts, searcher


def decision(code, **over):
    return {"code": code, "reason": "Шалтгаан.", "gir_rule": "GIR 1", "confidence": 0.98, "clarifying_question": "", "quick_replies": [], "lookup_headings": [], "retry_query": "", **over}


CAMERA = [cand(1, "900659", "Cameras")]


class Agent(unittest.TestCase):
    def test_a_brand_is_searched_by_what_it_is(self):
        out, prompts, searcher = run("Apple iPhone 15 Pro 256GB", CAMERA, "Smartphone", decision("851713"))
        self.assertEqual(searcher.queries, ["Smartphone"])
        self.assertEqual(out["code"], "851713")
        self.assertEqual(out["steps"][0], {"tool": "wording", "summary": "«Smartphone»"})
        self.assertEqual({c["hs6"] for c in out["candidates"]}, {"900659", "851713"}, "the first search's codes stay too")
        self.assertIn("Original: Apple iPhone 15 Pro 256GB\n\n", prompts[1], "the rewrite is for the search only")

    def test_a_translation_is_shown_to_the_llm(self):
        for line in ("Ухаалаг утас", "智能手机"):
            _, prompts, _ = run(line, CAMERA, "Smartphone", decision("851713"))
            self.assertIn(f"Original: {line}\nTranslation: Smartphone\n", prompts[1])

    def test_agreeing_with_its_own_wording_is_not_evidence(self):
        out, _, _ = run("Apple iPhone 15 Pro", CAMERA, "Smartphone", decision("851713"))
        self.assertEqual(out["confidence"], 0.85)
        self.assertFalse(out["confidence_signals"]["same_heading_as_search"])
        same, _, _ = run("Digital camera", CAMERA, "Digital camera", decision("900659"))
        self.assertEqual(same["confidence"], 0.98)

    def test_no_second_search_when_the_wording_is_the_same(self):
        out, _, searcher = run("Smartphone 5G, 20 pcs/ctn", CAMERA, "Smartphone 5G.", decision("900659"))
        self.assertEqual(searcher.queries, [])
        self.assertEqual([s["tool"] for s in out["steps"]], ["search_btkus", "gir_decide"])

    def test_the_search_words_never_become_product_facts(self):
        _, prompts, _ = run("Toyota Prius battery pack", CAMERA, "Battery pack for hybrid vehicle",
                            decision("900659", retry_query="nickel-metal hydride battery"), decision("850750"))
        self.assertEqual(len(prompts), 3)
        self.assertNotIn("hydride", prompts[2].split("## CANDIDATES")[0])

    def test_an_odd_reply_fails_only_its_own_line(self):
        out, _, _ = run("Smartphone", CAMERA, "Smartphone", [decision("851713")])
        self.assertEqual(out["decided_by"], "retrieval")
        self.assertTrue(out["needs_review"])


if __name__ == "__main__":
    unittest.main()
