"""Load the documents of the knowledge base: {"1": "text of document 1", "6a": "...", ...}."""
import re
from pathlib import Path

KNOWLEDGE_DIR = Path(__file__).parent / "knowledge"


def load_documents():
    documents = {}
    for path in sorted(KNOWLEDGE_DIR.glob("[0-9]*.txt")):  # skips "Meta Data.txt"
        doc_id = re.match(r"\d+[a-z]?", path.name).group(0)  # "6a - gcc...txt" -> "6a"
        documents[doc_id] = path.read_text(encoding="utf-8")
    return documents
