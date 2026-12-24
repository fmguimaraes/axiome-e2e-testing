"""One recorded case of the drafting suite, run on the service in the current folder. No model is asked.

    python recorded_draft.py CASE

Prints what the model was told, the verdict of each check, and how many proposals the run made.
"""

import asyncio
import json
import sys

from src.drafting.evaluation.runner import DraftingRun
from src.drafting.evaluation.system import ROOT, DraftingSystem, read_report
from src.drafting.files import SKILL, DraftingSkillFiles
from src.evals.case_sets import load_case_set
from src.evals.transport import RecordedTransport

skill = DraftingSkillFiles().manifest(SKILL)
cases = load_case_set(ROOT / "sets" / skill.evaluation_set, None)
case = next(each for each in cases.cases if each.id == sys.argv[1])
report = read_report({name: cases.root / name for name in case.inputs.documents}, case.inputs.parameters)
system, told = DraftingSystem(skill, RecordedTransport(ROOT / "recordings")), []


def ask(request):
    told.append(request.model_dump_json())
    return system._ask(request)


answer = asyncio.run(DraftingRun(skill, report, str(case.inputs.parameters["message"]), ask).answer())
print(json.dumps({
    "answer": answer,
    "told": told,
    "sentences": [each.text for each in report.draft.rendered],
    "values": [part.raw for table in report.tables for cell in table.cells for part in cell.components],
    "checks": [
        {"passed": each.passed, "claims": each.claim_count, "verified": each.verified_count,
         "failures": sorted({str(item.failure) for item in each.failures})}
        for each in report.checks
    ],
    "proposals": len(report.proposals),
}))
