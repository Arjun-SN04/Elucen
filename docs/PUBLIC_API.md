# Public API

Workspace admins create API keys in **Settings → API keys**. A key is shown once; only its hash is
stored. Requests act as the member who created the key, with that member's current role. A key stops
working when it's revoked or its creator leaves the workspace.

Send the key as a bearer token. The key decides the workspace, so paths don't name one.

```sh
export ELUCEN=https://api.example.com/v1
export KEY=elk_…
curl -H "Authorization: Bearer $KEY" $ELUCEN/api/me
```

Each key may make `API_RATE_LIMIT_PER_MINUTE` requests a minute (60 by default), and `/api/ask` also
counts against `CHAT_RATE_LIMIT_PER_MINUTE`. Over the limit the API answers `429` with
`error.details.retry_after` in seconds. Plan limits apply as in the app (`402`, `error.code = "plan_limit"`).

| Method | Path | What it does | Role |
| --- | --- | --- | --- |
| GET | `/api/me` | The key's workspace, name and role | any |
| GET | `/api/sources?status=ready&cursor=…` | List sources, newest first | any |
| GET | `/api/sources/{id}` | One source; poll `status` until `ready` | any |
| POST | `/api/sources` | Add a link (`{"kind": "link", "url": …}`) or a registered upload | editor |
| POST | `/api/sources/upload-url` | Start a file upload | editor |
| POST | `/api/ask` | Ask a question and get the cited answer | any |

## Add a web page

```sh
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"kind": "link", "url": "https://en.wikipedia.org/wiki/Photosynthesis"}' $ELUCEN/api/sources
```

## Add a file

```sh
# 1. Get an upload URL
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"filename": "notes.pdf", "size_bytes": 182044}' $ELUCEN/api/sources/upload-url
# 2. PUT the bytes to `upload_url` with the returned headers
curl -X PUT -H "Content-Type: application/pdf" --data-binary @notes.pdf "$UPLOAD_URL"
# 3. Register it
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"kind": "file", "storage_key": "'"$STORAGE_KEY"'", "filename": "notes.pdf"}' $ELUCEN/api/sources
```

## Ask

```sh
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"question": "What does chlorophyll absorb?"}' $ELUCEN/api/ask
```

```json
{
  "answer": "Chlorophyll absorbs mostly blue and red light [1].",
  "citations": [{"marker": 1, "source_id": "…", "source_title": "Photosynthesis", "quote": "…", "locator": {"page": 2}}],
  "conversation_id": "…",
  "message_id": "…",
  "model": "groq/llama-3.3-70b-versatile"
}
```

Optional fields: `source_ids` (limit a new conversation to some sources), `conversation_id` (ask a
follow-up in the same conversation) and `web_search` (when the workspace allows it). The exchange is
saved as a conversation of the key's creator, so it also appears in their chat history.
