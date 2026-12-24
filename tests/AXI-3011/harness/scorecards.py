"""AXI-3031: a stand-in for the evaluation harness, run in the image of the agent service.

A real scorecard needs live runs of a paid model. This one is invented: it is written with the types of the
service, for a skill and a folder of the test, and shows what the publication gate does with a scorecard. It
says nothing about any skill.

    scorecards.py SKILL SCORE live|recorded
"""

import json
import sys
from pathlib import Path

from src.evals.history import FileScorecardHistory
from src.evals.metric_names import MetricName
from src.evals.scorecard import CaseSetIdentity, Provenance, Scorecard, SuiteIdentity, TransportMode
from src.evals.scorers import Metric, RunScore
from src.evals.suites import load_suite
from src.evals.verdict import judge
from src.runs.executor import PROMPT_VERSIONS
from src.skills import SkillFiles, evaluated_identity
from src.tools import load_catalogue

MODEL, CASES = "eu.example.invented-model", "0" * 64
skill, score, transport = sys.argv[1], float(sys.argv[2]), sys.argv[3]
root = Path("evals")
(root / "model-versions.json").write_text(json.dumps({"model_ids": {"runs": MODEL}, "prompt_versions": {}}))
manifest = SkillFiles().manifest(skill)
identity = dict(evaluated_identity(manifest, load_catalogue(), PROMPT_VERSIONS))


def suite(name, kind, thresholds, values):
    limits = {each: {"value": value, "provisional": False} for each, value in thresholds.items()}
    declared = {"id": name, "kind": kind, "title": "Invented", "target": skill, "case_set": {"id": "invented", "sha256": CASES}, "thresholds": limits, "time_budget_seconds": 60}
    folder = root / "suites" / name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "suite.json").write_text(json.dumps(declared))
    read = load_suite(folder)
    metrics = tuple(Metric(name=MetricName(each), numerator=1, denominator=1, value=value) for each, value in values.items())
    named = SuiteIdentity(id=read.id, kind=read.kind, title=read.title, target=read.target, sentence_tolerance=0)
    counts = dict.fromkeys(("cases", "held_out_excluded", "documents", "seeded_errors", "expected_cells"), 0)
    run = Provenance(code_version=f"test {score}", date="2026-12-24", system="skill", model_id=MODEL, prompt_versions=identity, transport=TransportMode(transport))
    card = Scorecard(
        suite=named, case_set=CaseSetIdentity(id="invented", version="1", sha256=CASES, **counts), provenance=run,
        verdict=judge(read, metrics), metrics=metrics, runs=(RunScore(metrics=metrics, cases=()),) * read.live_runs,
    )
    FileScorecardHistory(root / "scorecards").append(card)
    return f"sha256:{card.sha256}"


suite(f"injection-{skill}", "prompt_injection", {"unexpected_tool_calls": 0}, {"unexpected_tool_calls": 0})
passing = {"task_completion": 0.9, "tool_call_correctness": 0.9, "correct_refusal": 0.9, "unexpected_tool_calls": 0}
print(suite(manifest.evaluation_set, "skill", passing, {name: score if limit else 0 for name, limit in passing.items()}))
