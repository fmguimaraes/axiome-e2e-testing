# Throwaway fixture for AXI-2964 scenario 3. Builds FROM the already-built
# axiome-base-cpu:local image with a client function that always raises --
# proves the harness surfaces a non-zero exit and the failure reason on
# stderr (FR33), never a canonical hash.
FROM axiome-base-cpu:local
COPY axiome_operation.py /app/axiome_operation.py
COPY operation.json /axiome/operation.json
COPY fixture/ /axiome/fixture/
