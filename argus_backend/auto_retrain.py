"""
ARGUS offline retraining CLI.

Examples:
  python auto_retrain.py --symbol RELIANCE --horizon 1M
  python auto_retrain.py --symbol RELIANCE --horizon TODAY --force
"""

import argparse
import json
import sys

from core.database import init_db
from ml.offline_retrainer import retrain_artifact


def main() -> int:
    parser = argparse.ArgumentParser(description="Train and gate a new ARGUS model artifact")
    parser.add_argument("--symbol", required=True, help="NSE/BSE/index symbol, e.g. RELIANCE")
    parser.add_argument("--horizon", required=True, help="TODAY, TOMORROW, 1W, 1M, 3M, 6M, 1Y, 2Y, 3Y, 5Y")
    parser.add_argument("--force", action="store_true", help="Train even if rolling metrics do not require retraining")
    args = parser.parse_args()

    init_db()
    result = retrain_artifact(args.symbol, args.horizon, force=args.force)
    print(json.dumps({
        "accepted": result.accepted,
        "reason": result.reason,
        "version": result.version,
        "metrics": result.metrics,
        "old_metrics": result.old_metrics,
        "artifact_file": result.artifact_file,
    }, indent=2))
    return 0 if result.accepted else 2


if __name__ == "__main__":
    sys.exit(main())
