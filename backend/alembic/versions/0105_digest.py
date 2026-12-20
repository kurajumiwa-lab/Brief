"""The digestive system's tissues: digest items, sources, progress, submissions.

Reader's Digest study (`docs/readers-digest-study.md`) build-out:

    digest_items      daily briefs, Business Power quizzes, Brief Editions
    digest_sources    the ingest queue (provenance-first)
    digest_progress   real quiz bookkeeping (one row per vendor per item)
    story_submissions the submission desk: trader stories in, verdicts + points out

Rollback drops all four — nothing outside the digest module reads them.

Revision ID: 0105_digest
Revises: 0104_body_organs
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0105_digest"
down_revision: Union[str, None] = "0104_body_organs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_SQL = """
CREATE TABLE digest_items (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    kind VARCHAR(16) NOT NULL,
    topic VARCHAR(12) DEFAULT 'trade' NOT NULL,
    status VARCHAR(12) DEFAULT 'draft' NOT NULL,
    publish_on DATE,
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    question TEXT,
    options JSONB,
    answer_index INTEGER,
    explanation TEXT,
    source_name VARCHAR(120) NOT NULL,
    source_url VARCHAR(500),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_digest_item_kind CHECK (kind IN ('brief', 'quiz', 'brief_edition')),
    CONSTRAINT ck_digest_item_topic CHECK (topic IN ('tax', 'money', 'trade', 'growth', 'market', 'trust')),
    CONSTRAINT ck_digest_item_status CHECK (status IN ('draft', 'published', 'retired')),
    CONSTRAINT ck_digest_item_title CHECK (length(title) BETWEEN 8 AND 160),
    CONSTRAINT ck_digest_item_quiz_shape CHECK (
        (kind = 'quiz' AND question IS NOT NULL AND jsonb_array_length(options) BETWEEN 2 AND 6
         AND answer_index >= 0 AND answer_index < jsonb_array_length(options))
        OR (kind <> 'quiz' AND question IS NULL)
    )
);
CREATE INDEX ix_digest_item_daily ON digest_items (kind, status, publish_on);

CREATE TABLE digest_sources (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    source_name VARCHAR(120) NOT NULL,
    source_url VARCHAR(500),
    source_text TEXT NOT NULL,
    kind VARCHAR(16) DEFAULT 'brief' NOT NULL,
    topic VARCHAR(12) DEFAULT 'trade' NOT NULL,
    title VARCHAR(160),
    publish BOOLEAN DEFAULT false NOT NULL,
    digested_at TIMESTAMP WITHOUT TIME ZONE,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_digest_source_kind CHECK (kind IN ('brief', 'quiz', 'brief_edition')),
    CONSTRAINT ck_digest_source_text CHECK (length(source_text) BETWEEN 40 AND 20000)
);

CREATE TABLE digest_progress (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    item_id UUID NOT NULL,
    answered_correctly BOOLEAN DEFAULT false NOT NULL,
    answered_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_digest_progress UNIQUE (vendor_id, item_id),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE,
    FOREIGN KEY(item_id) REFERENCES digest_items (id) ON DELETE CASCADE
);
CREATE INDEX ix_digest_progress_vendor_id ON digest_progress (vendor_id);
CREATE INDEX ix_digest_progress_item_id ON digest_progress (item_id);

CREATE TABLE story_submissions (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    desk VARCHAR(24) NOT NULL,
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    status VARCHAR(16) DEFAULT 'received' NOT NULL,
    reward_points INTEGER DEFAULT 0 NOT NULL,
    editor_note TEXT,
    published_edition_id UUID,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_story_submission_status CHECK (status IN ('received', 'in_review', 'accepted', 'published', 'declined')),
    CONSTRAINT ck_story_submission_desk CHECK (desk IN ('enterprise', 'ideas', 'experiences', 'neighbourhoods', 'networking-kitchen')),
    CONSTRAINT ck_story_submission_body CHECK (length(body) BETWEEN 40 AND 4000),
    CONSTRAINT ck_story_submission_reward CHECK (reward_points >= 0),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE INDEX ix_story_submission_author ON story_submissions (vendor_id, status);
"""

DOWNGRADE_SQL = """
DROP TABLE IF EXISTS story_submissions;
DROP TABLE IF EXISTS digest_progress;
DROP TABLE IF EXISTS digest_sources;
DROP TABLE IF EXISTS digest_items;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
