"""Parse operator-configured HTTPS handoff URLs without breaking status reads."""

from urllib.parse import urlsplit


def https_endpoint(value):
    if not value or any(c.isspace() or c in '\\?#' for c in value):
        return None
    try:
        uri = urlsplit(value)
        if (
            uri.scheme == 'https'
            and uri.hostname
            and uri.username is None
            and uri.password is None
            and uri.port != 0
        ):  # reading .port also validates a supplied port
            return uri
    except ValueError:
        pass
    return None
