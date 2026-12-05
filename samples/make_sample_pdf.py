"""
Generates samples/riverbend-library-2025.pdf, a short fictional annual report used for the demo.
All content is invented for this project. Requires fpdf2 (pip install fpdf2), dev-only.

    python samples/make_sample_pdf.py
"""
from pathlib import Path

from fpdf import FPDF

PAGES = [
    (
        "Riverbend Community Library: 2025 Annual Report",
        [
            "This report summarises the year at Riverbend Community Library, a fictional public "
            "library created as sample material for the OmniInsight demo. Every figure in it is invented.",
            "2025 was a year of growth. Membership, visits and program attendance all rose, while the "
            "library kept spending within its approved budget. The sections that follow cover membership "
            "and usage, programs, the budget, and the challenges and plans for 2026.",
            "Prepared by the Library Board, January 2026.",
        ],
    ),
    (
        "1. Membership and usage",
        [
            "At the end of 2025 the library had 12,480 active members, up 9 percent from 11,450 at the "
            "end of 2024. An active member is anyone who borrowed an item or used a library computer at "
            "least once during the year.",
            "The library recorded 186,300 in-person visits during 2025. The busiest month was July, with "
            "21,050 visits, driven by the summer reading challenge.",
            "Digital loans (e-books and audiobooks) reached 64,900, which is now 38 percent of all loans. "
            "Physical loans fell slightly to 105,900.",
        ],
    ),
    (
        "2. Programs",
        [
            "The Saturday Code Club, launched in February 2025, taught introductory programming to 42 "
            "teenagers across two terms. Each term ended with a showcase where members presented small "
            "games and websites they had built.",
            "The adult literacy program served 310 learners, supported by 55 trained volunteer tutors. "
            "Learners averaged 14 sessions each.",
            "The summer reading challenge enrolled 1,870 children, of whom 1,204 completed the challenge "
            "by reading at least ten books.",
        ],
    ),
    (
        "3. Budget",
        [
            "The approved operating budget for 2025 was $1.84 million. Actual spending was $1.79 million, "
            "leaving an underspend of $50,000 that will be carried into the 2026 maintenance reserve.",
            "Staff costs accounted for 61 percent of spending. Book and media acquisitions cost $212,000, "
            "of which $78,000 went to digital licences.",
            "Utilities and building maintenance cost $164,000. Programs, including the Code Club and the "
            "literacy program, cost $96,000, partly funded by a $40,000 grant from the Riverbend "
            "Community Foundation.",
        ],
    ),
    (
        "4. Challenges and plans for 2026",
        [
            "The planned roof repair over the reading room was delayed from autumn 2025 to spring 2026 "
            "because the only contractor bid came in 35 percent over the estimate. The board will re-tender "
            "the work in January.",
            "Starting in March 2026, Sunday opening hours will be extended from 4 hours to 7 hours "
            "(11:00 to 18:00), in response to the 2025 member survey.",
            "The library also plans to add a second Code Club group for adults and to replace 20 public "
            "computers that are more than six years old.",
        ],
    ),
]


def build(path: Path) -> None:
    pdf = FPDF(format="A4")
    pdf.set_margins(22, 22, 22)
    for i, (heading, paragraphs) in enumerate(PAGES, start=1):
        pdf.set_auto_page_break(True, margin=22)
        pdf.add_page()
        pdf.set_font("Helvetica", "B", 18 if i == 1 else 15)
        pdf.multi_cell(0, 9, heading)
        pdf.ln(4)
        pdf.set_font("Helvetica", "", 11.5)
        for paragraph in paragraphs:
            pdf.multi_cell(0, 6.5, paragraph)
            pdf.ln(3)
        # Footer sits inside the bottom margin; disable auto page break so it doesn't spawn a blank page.
        pdf.set_auto_page_break(False)
        pdf.set_y(-18)
        pdf.set_font("Helvetica", "I", 9)
        pdf.cell(0, 6, f"Page {i} of {len(PAGES)}", align="C")
    pdf.output(str(path))


if __name__ == "__main__":
    out = Path(__file__).with_name("riverbend-library-2025.pdf")
    build(out)
    print(f"wrote {out}")
