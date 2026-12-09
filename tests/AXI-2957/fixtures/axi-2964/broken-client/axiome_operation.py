"""Throwaway fixture for AXI-2964 scenario 3: a client function that always
raises. Proves the entrypoint's failure path (FR33) end to end -- a
non-zero exit, the exception text on stderr, and no canonical hash."""

from __future__ import annotations

import axiome_sdk


@axiome_sdk.operation
def run(ctx: axiome_sdk.RunContext) -> axiome_sdk.OperationResult:
    raise ValueError("axi-2964 scenario 3: the client function always fails")
