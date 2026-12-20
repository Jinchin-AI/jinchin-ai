import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from supplier_reply import read_reply  # noqa: E402

ITEMS = [{"n": n, "line": line, "product": p, "question": "?", "answers": []} for n, line, p in ((1, 4, "Steel pipe"), (2, 7, "Spare parts"))]
REPLY = "Hello,\n1. The pipe is  WELDED.\n2. We will check and tell you."


class Reply(unittest.TestCase):
    def read(self, answers):
        return read_reply(ITEMS, REPLY, "key", "model", call=lambda *a, **k: answers)

    def test_an_answer_is_kept_with_its_quote(self):
        got = self.read({"answers": [{"n": 1, "answer": "Гагнаастай", "quote": "The pipe is welded"}]})
        self.assertEqual(got, [{"n": 1, "answer": "Гагнаастай", "quote": "The pipe is welded"}])

    def test_an_answer_the_reply_does_not_state_is_dropped(self):
        for bad in ({"n": 2, "answer": "Экскаватор", "quote": "for excavators"}, {"n": 2, "answer": "x", "quote": "..."},
                    {"n": 3, "answer": "x", "quote": "welded"}, {"n": 1, "answer": " ", "quote": "welded"}, "x"):
            self.assertEqual(self.read({"answers": [bad]}), [])

    def test_one_answer_per_question_in_order(self):
        got = self.read({"answers": [{"n": 2, "answer": "b", "quote": "check"}, {"n": 1, "answer": "a", "quote": "welded"}, {"n": 1, "answer": "c", "quote": "pipe"}]})
        self.assertEqual([(a["n"], a["answer"]) for a in got], [(1, "a"), (2, "b")])

    def test_a_malformed_reply_is_an_error(self):
        for bad in ({}, [], {"answers": None}):
            with self.assertRaises(ValueError):
                self.read(bad)


if __name__ == "__main__":
    unittest.main()
