"""Try the pipeline from the terminal.

  python run.py "My IC from Lausanne to Bern was 75 minutes late ..."
  python run.py "..." --dry         (only show prompt 1, no model call)
  python run.py "..." --chat        (keep chatting after the answer)
When the model asks a question, you can answer it.
Press Enter on an empty line to stop.
"""
import json
import sys

from pipeline import Conversation, build_prompt1


def show(result):
    print("DOCUMENTS SENT:", result["doc_ids"])
    print("STATUS:", result["status"], "\n")
    print(result["text"], "\n")
    print("DATA:", json.dumps(result["data"], indent=2, ensure_ascii=False))
    if result["assessment"]:
        print("ASSESSMENT (computed by the code):", json.dumps(result["assessment"], indent=2, ensure_ascii=False))


def main():
    args = sys.argv[1:]
    dry, chat = "--dry" in args, "--chat" in args
    args = [a for a in args if a not in ("--dry", "--chat")]
    question = " ".join(args)
    if not question:
        sys.exit(__doc__)

    print("QUESTION:", question, "\n")
    if dry:
        print(build_prompt1(question))
        return

    conversation = Conversation()
    message = question
    while message:
        result = conversation.say(message)
        show(result)
        if result["status"] == "SUFFICIENT" and not chat:
            break
        message = input("\nYour message (Enter to stop): ").strip()


main()
