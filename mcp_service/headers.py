"""Prevent intermediary caches/referrers from retaining grants or tool output."""

from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse
from provider import BridgeUnavailable, SCOPE


class PrivateResponses:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        async def private(message):
            if message['type'] == 'http.response.start':
                headers = MutableHeaders(scope=message)
                headers['Cache-Control'] = 'no-store'
                headers['Referrer-Policy'] = 'no-referrer'
                challenge = headers.get('www-authenticate', '')
                if (
                    scope.get('path') == '/mcp'
                    and challenge.startswith('Bearer ')
                    and 'scope="' not in challenge
                ):
                    headers['WWW-Authenticate'] = challenge + f', scope="{SCOPE}"'
            await send(message)

        try:
            await self.app(scope, receive, private)
        except BridgeUnavailable:
            # Introspection can fail in the authentication middleware itself.
            await JSONResponse({'error': 'temporarily_unavailable'}, status_code=503)(scope, receive, private)
