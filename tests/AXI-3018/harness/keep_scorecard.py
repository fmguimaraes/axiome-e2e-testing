"""Runs the drafting suite of the service in the current folder, and keeps its scorecard where a publication looks."""

import sys
from pathlib import Path
from tempfile import mkdtemp

from src.drafting.evaluation.system import DRAFTING_HARNESS, ROOT, _arguments, _dependencies
from src.drafting.files import SKILL, DraftingSkillFiles
from src.evals.gate import main

skill = DraftingSkillFiles().manifest(SKILL)
out = Path(mkdtemp())
code = main([*_arguments(skill, ROOT, out), "--history", str(DRAFTING_HARNESS.history)], _dependencies(skill))
print((out / "gate.json").read_text("utf-8"))
sys.exit(code)
