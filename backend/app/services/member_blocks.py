"""Member contact surfaces respect blocks in both directions."""

from sqlalchemy import select, union

from app.modules.outside.models import OutsideContentReport as Report


def blocked_ids(viewer_id):
    return union(
        select(Report.target_vendor_id).where(
            Report.reporter_vendor_id == viewer_id,
            Report.is_block.is_(True),
            Report.target_vendor_id.is_not(None),
        ),
        select(Report.reporter_vendor_id).where(
            Report.target_vendor_id == viewer_id, Report.is_block.is_(True)
        ),
    )
