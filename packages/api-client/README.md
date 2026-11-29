# @elucen/api-client

Typed client for the Elucen API, built with [openapi-typescript](https://openapi-ts.dev) and [openapi-fetch](https://openapi-ts.dev/openapi-fetch/).

`openapi.json` and `src/schema.d.ts` are **generated**; don't edit them by hand. After changing API endpoints, run from the repo root:

```bash
make gen-client
```

CI fails if the committed client is out of date.

```ts
import { createApiClient, unwrap } from "@elucen/api-client";

const api = createApiClient({ baseUrl: "http://localhost:8000", getToken: async () => token });
const workspaces = unwrap(await api.GET("/v1/workspaces"));
```

`unwrap` returns the response data, or throws an `ApiError` (`status`, `code`, `message`, `details`) built from the API's error shape.

Streaming endpoints (answers, workspace events) use server-sent events. Browsers' `EventSource` can't send an `Authorization` header, so read them with `openStream`:

```ts
import { openStream, type AnswerEvent } from "@elucen/api-client";

for await (const e of openStream<AnswerEvent>({
  baseUrl, token, method: "POST",
  path: `/v1/workspaces/${wid}/conversations/${cid}/messages`,
  body: { content: "What does the report conclude?" },
})) {
  if (e.event === "token") process.stdout.write(e.data.text);
}
```
