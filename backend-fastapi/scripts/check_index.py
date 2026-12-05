"""Checks the Atlas Vector Search index. Run from backend-fastapi/: python -m scripts.check_index"""
import sys

from app.services.vector_store import check_vector_index

result = check_vector_index()
if result["ok"]:
    print("OK: vector index exists, is queryable and matches the expected definition.")
    sys.exit(0)

print("Vector index check FAILED:")
for problem in result["problems"]:
    print(f"  - {problem}")
sys.exit(1)
