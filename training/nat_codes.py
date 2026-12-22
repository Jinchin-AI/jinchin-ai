"""Every 8-digit БТКУС code by its 6 digits, for the site's server (frontend/src/data/nat-codes.json).

Run again whenever outputs/gaali_btkus_meta.json changes: python -m training.nat_codes
frontend/tests/nat-codes.test.mjs fails while the two differ.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

meta = json.loads((ROOT / "outputs" / "gaali_btkus_meta.json").read_text(encoding="utf-8"))
# Only the last two digits are kept: the first six are the key.
codes = {hs6: "".join(sorted(n["code"][6:] for n in v.get("nat", []) if len(n["code"]) == 8)) for hs6, v in sorted(meta.items())}
out = ROOT / "frontend" / "src" / "data" / "nat-codes.json"
out.write_text(json.dumps(codes, separators=(",", ":")), encoding="utf-8")
print(len(codes), "6-digit codes,", sum(len(v) // 2 for v in codes.values()), "8-digit codes")
