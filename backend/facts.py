"""Facts the broker must state because the subheadings of a heading are split by them.

The LLM tends to assume these from a brand ("Prius battery" -> nickel-metal hydride), so the rule is checked in code.
"""
import re

# heading -> (the description states it, what the assumed thing is called, question, answers)
_FACTS = {
    "8507": (
        re.compile(
            r"\bli[- ]?(?:ion|po)\b|lithium|life?po4|\blfp\b|\bni[- ]?(?:mh|cd|fe)\b|nickel|cadmium|\blead[- ]?(?:acid|carbon|calcium)|\bagm\b|\bgel\b|\bsla\b|vrla|"
            r"\bлити|никель|кадми|тугалга|гель|свинц|кислотн|锂|镍|铅",
            re.I,
        ),
        "Аккумуляторын төрлийг",
        "Аккумулятор нь ямар төрлийн вэ?",
        ["Литий-ион", "Никель-металл гидрид", "Хар тугалга-хүчлийн"],
    ),
    "8506": (
        re.compile(
            r"alkaline|mangan|lithium|silver|mercur|zinc|\bcr ?\d{4}\b|\blr ?\d+\b|шүлт|манган|лити|мөнгөн ус|мөнгөний|цайр|щелоч|марганц|锂|碱",
            re.I,
        ),
        "Батарейны төрлийг",
        "Батарей нь ямар төрлийн вэ?",
        ["Шүлтлэг (манганы)", "Литийн", "Мөнгөний ислийн"],
    ),
}
_PARTS = {"850790", "850690"}  # parts are classified the same whatever the chemistry


def missing_fact(description, hs6):
    """(note for the reason, question, answers) when the chosen code rests on something the line does not say."""
    fact = _FACTS.get(hs6[:4])
    if not fact or hs6 in _PARTS or fact[0].search(description):
        return None
    _, name, question, answers = fact
    return f"{name} тайлбарт бичээгүй тул энэ бол таамаг.", question, list(answers)
