"""Wasta Editions — a publishing engine for the whole ecosystem.

An edition is a *presentation layer* attached to a record that already exists:
an event, a co-buy, a seller, a service, a group, or an advertiser's own
destination. The edition never copies the facts of the thing it presents — it
reads them live (`subjects.py`) — so nobody has to maintain the same
information twice.

    GET    /api/editions                    the public discovery feed
    GET    /api/editions/templates          the guided template catalogue
    GET    /api/editions/{slug}             one edition, with its live subject
    POST   /api/editions/{slug}/open        count an open (public)
    POST   /api/editions/{slug}/tap         count a call-to-action tap (public)
    GET    /api/editions/mine               my editions, drafts included
    GET    /api/editions/subjects           what I may attach an edition to
    POST   /api/editions                    create (draft or published)
    PATCH  /api/editions/{id}               edit
    POST   /api/editions/{id}/publish       publish
    POST   /api/editions/{id}/unpublish     back to draft
    DELETE /api/editions/{id}               remove
    POST   /api/editions/media              upload a slide's audio or video
"""
