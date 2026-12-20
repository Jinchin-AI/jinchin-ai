import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from supplier import supplier_questions  # noqa: E402

ITEMS = [{"product": "Steel pipe", "question": "Гагнаастай юу?", "answers": []}, {"product": "Spare parts", "question": "Юуны сэлбэг вэ?", "answers": []}]


class Supplier(unittest.TestCase):
    def ask(self, reply):
        return supplier_questions(ITEMS, "en", "key", "model", call=lambda *a, **k: reply)

    def test_questions_keep_their_order(self):
        self.assertEqual(self.ask({"questions": ["Welded  or\nseamless?", "For which machine?"]}), ["Welded or seamless?", "For which machine?"])

    def test_a_missing_or_empty_question_is_refused(self):
        for bad in ({"questions": ["one"]}, {"questions": ["one", " "]}, {"questions": None}, []):
            with self.assertRaises(ValueError):
                self.ask(bad)


if __name__ == "__main__":
    unittest.main()
