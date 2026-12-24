"""The gate of the agent service on live runs, with recorded answers in the place of the model: nothing is paid.

    python live_runs.py MODEL_ID WORDS LEFT_OUT_IN_RUN <the options of src.evals.gate>

Every answer is a recording that says MODEL_ID wrote it. In the run of that number (0: in none) the answers lose WORDS.
"""

import json
import os
import sys
from collections import Counter
from pathlib import Path

from src.evals import wiring
from src.evals.gate import LIVE_SWITCH, GateDependencies, main
from src.evals.transport import RecordedTransport

model, words, left_out_in = sys.argv[1], sys.argv[2], int(sys.argv[3])


class Replayed:
    def __init__(self):
        self.recordings, self.asked = RecordedTransport(Path("evals/recordings")), Counter()

    def complete(self, call_site, request):
        answer = self.recordings.complete(call_site, request)
        key = answer["request_key"]
        self.asked[key] += 1
        text = json.dumps(answer | {"authored_by": f"model:{model}"})
        return json.loads(text.replace(words, "") if self.asked[key] == left_out_in else text)


environ = {**os.environ, LIVE_SWITCH: "true"}
sys.exit(main([*sys.argv[4:], "--transport", "live"], GateDependencies(wiring.default_registry(), Replayed, environ)))
