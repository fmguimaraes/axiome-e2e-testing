# Throwaway fixture for AXI-2964 scenario 2 (manual-e2e). Builds FROM the
# already-built axiome-base-cpu:local image and carries a deliberately
# FR36-invalid manifest (resources.gpu > 0 with no gpu.tolerance) -- never
# run, only built so the harness can extract and reject it.
FROM axiome-base-cpu:local
COPY operation.json /axiome/operation.json
