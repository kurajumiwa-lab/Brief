"""Standalone Streamable HTTP resource + single pre-registered OAuth client.
Run: uvicorn server:create_app --factory --host 0.0.0.0 --port $PORT --no-access-log
"""

import os
import re
from dataclasses import dataclass
from typing import Annotated
from urllib.parse import urlsplit

from mcp import types
from mcp.server.auth.handlers.authorize import AuthorizationHandler
from mcp.server.auth.handlers.revoke import RevocationHandler
from mcp.server.auth.handlers.token import TokenHandler
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.middleware.client_auth import ClientAuthenticator
from mcp.server.auth.settings import AuthSettings
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel, ConfigDict, Field
from starlette.requests import Request
from starlette.responses import JSONResponse

from headers import PrivateResponses
from provider import Bridge, Provider, SCOPE, key


@dataclass(repr=False)
class Config:
    origin: str
    app_origin: str
    client_id: str
    client_secret: str
    redirect_uri: str
    bridge_secret: str

    def __post_init__(self):
        for url in (self.origin, self.app_origin, self.redirect_uri):
            u = urlsplit(url)
            if (
                u.scheme != 'https'
                or not u.hostname
                or u.username
                or u.password
                or u.query
                or u.fragment
                or (url in (self.origin, self.app_origin) and u.path)
            ):
                raise ValueError('Use canonical HTTPS origins and an exact HTTPS callback')
        if (
            not self.client_id
            or min(len(self.client_secret), len(self.bridge_secret)) < 32
            or self.client_secret == self.bridge_secret
        ):
            raise ValueError('Configure independent private credentials')

    @property
    def resource(self):
        return self.origin + '/mcp'


class Profile(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(min_length=1, pattern=r'\S')
    # Optional display fields are omitted, never inferred, when not returned.
    name: str = ''
    nickname: str = ''


class CreatorMatch(BaseModel):
    handle: str
    headline: str
    city: str
    from_kes: int


class CreatorMatches(BaseModel):
    items: list[CreatorMatch]


class CampaignBrief(BaseModel):
    id: str
    title: str
    objective: str
    location: str
    budget_kes: int
    deliverables: str | None
    deadline: str | None


class Campaigns(BaseModel):
    items: list[CampaignBrief]


OUTPUTS = {'get_profile': Profile, 'find_creators': CreatorMatches, 'browse_campaigns': Campaigns}


class MarketplaceMCP(FastMCP):
    # The SDK's automatic output conversion validates error results as if they
    # were successful. A revoked grant must return an OAuth challenge, never a
    # fabricated profile. Publish success schemas here and validate in read().
    async def list_tools(self):
        return [
            t.model_copy(update={'outputSchema': OUTPUTS[t.name].model_json_schema()})
            for t in await super().list_tools()
        ]


async def bounded_form(request):
    # Token exchanges are small urlencoded forms. Bound streamed/chunked bodies
    # as well as Content-Length before either SDK handler parses anything.
    from urllib.parse import parse_qsl

    if request.headers.get('content-type', '').split(';')[0] != 'application/x-www-form-urlencoded':
        return None
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > 16_384:
            return None
        raw.extend(chunk)
    try:
        pairs = parse_qsl(raw.decode(), keep_blank_values=True, max_num_fields=16, strict_parsing=True)
    except (ValueError, UnicodeError):
        return None
    if len(dict(pairs)) != len(pairs):
        return None

    # Hand a fresh bounded request to the SDK; don't depend on Starlette's private body/form cache.
    async def receive():
        return {'type': 'http.request', 'body': bytes(raw), 'more_body': False}

    return dict(pairs), Request(request.scope, receive)


def create_app(config=None, bridge=None):
    config = config or Config(
        *(
            os.environ['MCP_' + k]
            for k in ('ORIGIN', 'APP_ORIGIN', 'CLIENT_ID', 'CLIENT_SECRET', 'REDIRECT_URI', 'BRIDGE_SECRET')
        )
    )
    bridge = bridge or Bridge(config.app_origin, config.bridge_secret)
    provider = Provider(config, bridge)
    server = MarketplaceMCP(
        'Wasta creator services',
        stateless_http=True,
        json_response=True,
        token_verifier=provider,
        auth=AuthSettings(
            issuer_url=config.origin,
            resource_server_url=config.resource,
            validate_token_resource=True,
            required_scopes=[SCOPE],
        ),
        transport_security=TransportSecuritySettings(
            allowed_hosts=[urlsplit(config.origin).netloc],
            allowed_origins=[config.origin, 'https://chatgpt.com'],
        ),
        max_request_body_size=65536,
    )
    auth = ClientAuthenticator(provider)
    invalid = lambda: JSONResponse(
        {'error': 'invalid_request'}, status_code=400, headers={'Cache-Control': 'no-store'}
    )

    @server.custom_route('/.well-known/oauth-authorization-server', methods=['GET'])
    async def metadata(request):
        return JSONResponse(
            {
                'issuer': config.origin + '/',
                'authorization_endpoint': config.origin + '/authorize',
                'token_endpoint': config.origin + '/token',
                'revocation_endpoint': config.origin + '/revoke',
                'grant_types_supported': ['authorization_code', 'refresh_token'],
                'response_types_supported': ['code'],
                'scopes_supported': [SCOPE],
                'code_challenge_methods_supported': ['S256'],
                'token_endpoint_auth_methods_supported': ['client_secret_post'],
                'revocation_endpoint_auth_methods_supported': ['client_secret_post'],
            }
        )

    @server.custom_route('/.well-known/oauth-protected-resource', methods=['GET'])
    async def resource_metadata(request):
        return JSONResponse(
            {
                'resource': config.resource,
                'authorization_servers': [config.origin + '/'],
                'scopes_supported': [SCOPE],
                'bearer_methods_supported': ['header'],
            }
        )

    @server.custom_route('/authorize', methods=['GET'])
    async def authorize(request):
        q = request.query_params
        if (
            len(q) != len(q.multi_items())
            or q.get('code_challenge_method') != 'S256'
            or q.get('redirect_uri') != config.redirect_uri
        ):
            return invalid()
        return await AuthorizationHandler(provider).handle(request)

    @server.custom_route('/token', methods=['POST'])
    async def token(request):
        body = await bounded_form(request)
        if not body:
            return invalid()
        form, bounded = body
        if form.get('resource') != config.resource or (
            form.get('grant_type') == 'authorization_code'
            and (
                form.get('redirect_uri') != config.redirect_uri
                or not re.fullmatch(r'[A-Za-z0-9._~-]{43,128}', form.get('code_verifier', ''))
            )
        ):
            return invalid()
        return await TokenHandler(provider, auth).handle(bounded)

    @server.custom_route('/revoke', methods=['POST'])
    async def revoke(request):
        body = await bounded_form(request)
        return await RevocationHandler(provider, auth).handle(body[1]) if body else invalid()

    meta = {'securitySchemes': [{'type': 'oauth2', 'scopes': [SCOPE]}]}
    hints = types.ToolAnnotations(
        readOnlyHint=True, destructiveHint=False, openWorldHint=False, idempotentHint=True
    )

    async def read(tool, **args):
        token = get_access_token()
        result = (
            await bridge.post('read', {**key('access', token.token), 'tool': tool, **args})
            if token and token.resource == config.resource and SCOPE in token.scopes
            else None
        )
        if result is None:
            return types.CallToolResult(
                isError=True,
                content=[types.TextContent(type='text', text='Reconnect your account to continue.')],
                _meta={
                    'mcp/www_authenticate': [
                        f'Bearer resource_metadata="{config.origin}/.well-known/oauth-protected-resource/mcp", scope="{SCOPE}"'
                    ]
                },
            )
        checked = OUTPUTS[tool].model_validate(result)
        return types.CallToolResult(
            structuredContent=checked.model_dump(exclude_unset=True),
            content=[types.TextContent(type='text', text=checked.model_dump_json(exclude_unset=True))],
        )

    @server.tool(meta={**meta, 'openai/profile': True}, annotations=hints)
    async def get_profile() -> types.CallToolResult:
        """Identify only the account that authorized this connection."""
        return await read('get_profile')

    @server.tool(meta=meta, annotations=hints)
    async def find_creators(
        city: Annotated[str, Field(max_length=100)] = '',
        niche: Annotated[str, Field(max_length=40)] = '',
        max_kes: Annotated[int, Field(ge=0, le=100_000_000)] | None = None,
    ) -> types.CallToolResult:
        """Find available, opted-in creators with published services that fit a city, niche or KES package budget."""
        return await read('find_creators', city=city, niche=niche, max_kes=max_kes)

    @server.tool(meta=meta, annotations=hints)
    async def browse_campaigns() -> types.CallToolResult:
        """Read open member-visible campaign briefs. Excludes private negotiations and bookings."""
        return await read('browse_campaigns')

    app = server.streamable_http_app()
    app.add_middleware(PrivateResponses)
    return app
