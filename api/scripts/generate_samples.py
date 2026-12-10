"""Generate the synthetic sample merchants into data/samples/.

Usage (from the repo root):
    python api/scripts/generate_samples.py            # default seeds
    python api/scripts/generate_samples.py --seed 7   # offset all seeds
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "api"))

from app.synth import PROFILES, generate_merchant  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ROOT / "data" / "samples")
    parser.add_argument("--months", type=int, default=12)
    parser.add_argument("--seed", type=int, default=0, help="offset added to every profile's base seed")
    parser.add_argument("--json", action="store_true", help="also write a JSON copy of each merchant")
    args = parser.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    index = []
    for p in PROFILES:
        df = generate_merchant(p, months=args.months, seed=p.seed + args.seed)
        out = df.assign(timestamp=df["timestamp"].dt.strftime("%Y-%m-%d %H:%M:%S"))
        # Explicit LF line endings keep the files byte-identical across operating systems.
        out.to_csv(args.out / f"{p.id}.csv", index=False, lineterminator="\n")
        if args.json:
            (args.out / f"{p.id}.json").write_text(
                json.dumps({"merchant_name": p.name, "transactions": out.to_dict(orient="records")}, indent=1),
                newline="\n",
            )
        index.append({**p.meta(), "file": f"{p.id}.csv", "transactions": len(df)})
        print(f"{p.id:24s} {p.profile:11s} {len(df):6d} transactions")
    (args.out / "index.json").write_text(json.dumps(index, indent=2) + "\n", newline="\n")


if __name__ == "__main__":
    main()
