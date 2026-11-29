"""Response and access-log policy for the creator marketplace and OAuth handoffs."""

import logging

from starlette.datastructures import MutableHeaders

CONSENT = '/connections/chatgpt'
CALLBACK = '/api/social-connections/tiktok/callback'
PRIVATE = (
    '/api/grabhub',
    '/api/campaigns',
    '/api/creators',
    '/api/event-desk',
    '/api/chatgpt',
    '/api/social-connections',
    '/api/notifications',
    '/api/outside/activity',
    '/api/chat',
)


class OAuthAccessLogFilter(logging.Filter):
    def filter(self, record):
        # Uvicorn's access record contains (client, method, request-target,
        # version, status). These two browser handoffs have confidential query
        # parameters. The hosting proxy must also exclude them from its logs.
        if isinstance(record.args, tuple) and len(record.args) >= 3:
            target = record.args[2]
            if isinstance(target, str) and target.partition('?')[0].rstrip('/') in (CONSENT, CALLBACK):
                return False
        return True


class PrivateCreatorResponses:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        path = scope.get('path', '').rstrip('/')
        if scope['type'] != 'http' or not (
            path == CONSENT or any(path == p or path.startswith(p + '/') for p in PRIVATE)
        ):
            return await self.app(scope, receive, send)

        async def private(message):
            if message['type'] == 'http.response.start':
                headers = MutableHeaders(scope=message)
                # Preserve an existing private, no-store directive (e.g. a voice note).
                directives = {d.strip().lower() for d in headers.get('cache-control', '').split(',')}
                if 'no-store' not in directives:
                    headers['Cache-Control'] = 'no-store'
                if path in (CONSENT, CALLBACK):
                    headers['Referrer-Policy'] = 'no-referrer'
                if path == CONSENT:
                    headers['Content-Security-Policy'] = "frame-ancestors 'none'"
                    headers['X-Frame-Options'] = 'DENY'
            await send(message)

        await self.app(scope, receive, private)
