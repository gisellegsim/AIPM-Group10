"""Ask the pipeline a question from the terminal.

Examples:
  python ask.py "My IC from Lausanne to Bern was 75 minutes late..."
  python ask.py --file eval/requests/req2.txt
  python ask.py --file eval/requests/req2.txt --trace     (also print every raw LLM reply)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

from rag import Conversation, RagPipeline, build_llm_from_env  # noqa: E402

# Windows terminals often default to a code page that can't print "≥", "€" or French accents.
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        stream.reconfigure(encoding="utf-8", errors="replace")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("question", nargs="?", help="The passenger's question")
    parser.add_argument("--file", help="Read the question from a text file")
    parser.add_argument("--trace", action="store_true", help="Print every raw LLM reply")
    args = parser.parse_args()

    if args.file:
        question = Path(args.file).read_text(encoding="utf-8").strip()
    elif args.question:
        question = args.question
    else:
        parser.error("give a question or --file")

    pipeline = RagPipeline(build_llm_from_env())
    conversation = Conversation()
    print(f"LLM: {pipeline.llm.name}\n\nQUESTION:\n{question}\n")

    message = question
    while True:
        result = pipeline.handle(conversation, message)

        if args.trace:
            for entry in result.trace:
                print(f"--- {entry['step']} ---")
                print(entry.get("reply") or json.dumps({k: v for k, v in entry.items() if k != "step"}))
                print()

        print("STEP 1 – journey facts:")
        print(json.dumps(result.journey_facts, indent=2, ensure_ascii=False))
        print("\nDocuments selected:", ", ".join(result.provided_documents) or "(none)")
        for r in result.requested_documents:
            print(f"  - {r.get('number')}: {r.get('reason', '')}")

        if result.type == "question":
            print(f"\nTHE ASSISTANT NEEDS MORE INFORMATION:\n{result.text}\n")
            message = input("Your answer (press Enter to stop): ").strip()
            if not message:
                break
            print()
            continue

        print(f"\nANSWER ({result.status}):\n{result.text}\n")
        print("Sources parsed from the citations:")
        for s in result.sources:
            print(f"  [{s['id']}] {s['title']} – sections: {', '.join(s['sections']) or '-'}")
        break


if __name__ == "__main__":
    main()
