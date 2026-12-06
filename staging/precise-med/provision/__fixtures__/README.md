# Tiny §10.1 fixtures for AXI-2903 unit tests

Area A (AXI-2902) generates the real files in parallel; these are
hand-written, minimal stand-ins that follow the same contract shape (column
names, manifest format) so `fixtureLoader.spec.ts` can exercise FR10's
"verify every input file against `data/manifest.json`" without depending on
the real generator landing first. They are built on the fly by the spec
(see `buildFixtureTree` in `fixtureLoader.spec.ts`) into a temp directory —
nothing here is read directly by the test.
