"""Security helpers. Auth will be added before any network-facing deployment."""


def is_local_binding(host: str) -> bool:
    return host in {"127.0.0.1", "localhost", "::1"}
