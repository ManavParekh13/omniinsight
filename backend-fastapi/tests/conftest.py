import os
import sys
from pathlib import Path

# Test configuration, set before any app module is imported. Nothing here talks to a real service:
# MongoClient connects lazily and every test that would touch Mongo, the embedding model or Groq
# replaces that call.
os.environ.update(
    MONGO_URI="mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=100",
    MONGO_DB_NAME="omniinsight-test",
    GROQ_API_KEY="test-key",
    INTERNAL_API_SECRET="test-internal-secret",
    MIN_RELEVANCE_SCORE="0.52",
    RELEVANCE_MARGIN="0.1",
    MAX_PAGES="10",
)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest  # noqa: E402
from fpdf import FPDF  # noqa: E402


@pytest.fixture
def make_pdf():
    """make_pdf(["page 1 text", "", "page 3 text"]) -> PDF bytes. "" makes a page with no text layer."""

    def build(pages: list[str]) -> bytes:
        pdf = FPDF()
        pdf.set_font("Helvetica", size=11)
        for text in pages:
            pdf.add_page()
            if text:
                pdf.multi_cell(0, 6, text)
            else:
                pdf.rect(20, 20, 100, 100, style="F")  # an image-like page: drawing, no text
        return bytes(pdf.output())

    return build


INTERNAL = {"x-internal-secret": "test-internal-secret"}
