"""Soko — the commercial network inside the app.

Three engines that share one listing table and one lifecycle:

    clearance  stock that has to move
    advert     a business offering or asking
    artist     a rate card an advertiser can licence

Kenya, Uganda and Tanzania. A price is stated in the currency of its country
and is never converted; the platform records what people agreed and never
holds, moves or settles money.

    from app.modules.commercial import router, service, licences, intelligence, models, schemas
"""
