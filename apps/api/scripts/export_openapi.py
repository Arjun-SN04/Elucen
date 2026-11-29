"""Write the OpenAPI schema to stdout (or a file) without starting the server.

Usage (from apps/api): uv run python -m scripts.export_openapi [output.json]
"""

import json
import sys

from app.main import create_app


def main() -> None:
    schema = create_app().openapi()
    out = json.dumps(schema, indent=2, sort_keys=True) + "\n"
    if len(sys.argv) > 1:
        with open(sys.argv[1], "w", encoding="utf-8") as fh:
            fh.write(out)
    else:
        sys.stdout.write(out)


if __name__ == "__main__":
    main()
