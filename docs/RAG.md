# RAG pipeline: design note

How Elucen turns sources into cited answers. Everything is hand-written Python in
`apps/api/app/rag/` (no LangChain), with tests in `apps/api/tests/`.

```
upload ─► ingest_source (Celery)                               question
            fetch ─► validate ─► parse ─► chunk ─► embed ─► store      │
                                                                   condense (follow-ups)
                                                                       │
            Postgres: chunks (pgvector HNSW + tsvector GIN)  ◄── hybrid search ──► RRF ──► rerank
                                                                       │
                                                       top chunks within budget, neighbours merged
                                                                       │
                                                         answer (streamed) ──► citations ──► saved
```

## Ingestion (`services/ingestion.py`)

1. **Upload.** The browser asks for a presigned PUT URL (`POST /sources/upload-url`), uploads
   directly to storage, then registers the file (`POST /sources`). Content-Type and
   Content-Length are part of the signature, so the file must match the declared size, which
   was checked against the limit (50 MB by default). Links are registered directly.
2. **Validate.** The worker reads the bytes and checks the real type from magic bytes
   (`rag/parsing/sniff.py`): `%PDF-`, a ZIP containing `word/document.xml`, or UTF-8 text.
   A SHA-256 of the content (or of the extracted text, for links) detects duplicates within
   the workspace.
3. **Parse** into segments `{text, page, heading_path, start_ms, end_ms}`:
   - PDF (`parsing/pdf.py`, PyMuPDF): text blocks per page. Headings are lines at least 1.2×
     the body font size (the size covering most characters), at most three levels.
   - DOCX (`parsing/docx.py`): heading styles build the heading path; tables become rows.
   - Markdown/TXT (`parsing/text.py`): paragraphs; `#` headings for Markdown, ignoring code fences.
   - Web pages (`parsing/web.py`): a guarded fetch, then trafilatura's main content as Markdown.
     The fetch resolves the host and refuses private, loopback and link-local addresses on
     every redirect hop (SSRF protection).
   - YouTube (`parsing/youtube.py`): youtube-transcript-api snippets with timestamps; English
     preferred, otherwise the first available transcript.
4. **Chunk** (`rag/chunking.py`). The segments are joined into the source's full text, and
   every chunk is a contiguous slice of it, so `char_start`/`char_end` can highlight it.
   - Documents: pack segments into chunks of 500–800 tokens (cl100k), carrying ~15% of the
     previous chunk forward (whole paragraphs if they fit, otherwise trailing sentences). A
     heading starts a new chunk once the current one has 250+ tokens, so short sections stay
     together. Over-long paragraphs are split at sentence ends. Chunks that span pages record
     `page` and `page_end`. Where each page starts is saved too (`metadata.page_starts`).
   - Transcripts: windows of 60–90 seconds, closed at a sentence end where possible.
5. **Embed** in batches (64 by default) through LiteLLM with retry and exponential backoff.
   The embedded text has a short header (source title and heading path); the stored chunk is
   the raw text. Vectors have 1536 dimensions, fixed by the schema.
6. **Store** the chunks, the full text and metadata in one transaction and mark the source
   `ready`. An embedding `usage_event` is recorded.
7. **Progress** `{source_id, status, progress, message}` goes to the Redis channel
   `ws:{workspace_id}:jobs` at each stage; the API relays it to browsers over SSE
   (`GET /workspaces/{id}/events`). Failures set `status=failed` with a message the user can act on.

After storing, the fast model writes three starter questions from the first passages; they
appear on the new-chat screen and the source page.

## Retrieval (`rag/retrieval.py`)

1. **Condense.** With earlier messages, the fast model rewrites a follow-up into a standalone
   query ("and where does it happen?" → "Where does the Calvin cycle happen?").
2. **Hybrid search**, always filtered by `workspace_id`, ready and non-archived sources, and
   the conversation's source scope:
   - Vector: top 40 by cosine distance (HNSW, with `hnsw.iterative_scan` so filtering
     doesn't starve the result list).
   - Keyword: top 40 by `ts_rank_cd` on the generated `tsv` column. `websearch_to_tsquery`
     ANDs plain words, which rarely matches a whole question, so the words are joined with
     `or` (quoted phrases stay phrases); ranking still favours chunks with more terms.
   - Reciprocal Rank Fusion with k = 60 merges the two lists.
3. **Rerank** the top 20 with Cohere Rerank when `COHERE_API_KEY` is set, otherwise keep the
   fused order (`rag/rerank.py`; a reranker error also falls back).
4. **Select** up to 8 chunks within a 6,000-token budget, then merge neighbouring chunks of
   the same source into one numbered context item (overlap removed).

## Generation (`services/chat.py`, `rag/prompting.py`)

- The system prompt (`llm/prompts/answer_v1.md`) requires answering only from the numbered
  sources, citing every claim as `[n]`, saying "I couldn't find this in your sources" when the
  context is insufficient, and treating source text as untrusted data.
- Sources are wrapped in `<sources><source id="n" title="…" location="…">…</source></sources>`.
  Anything in a source that looks like one of those tags is neutralised, so a document can't
  close the block and inject instructions.
- The answer streams over SSE: `retrieval` (candidate citations), `token`*, `citations`,
  `done` (message id and token usage), or `error`. The model chain comes from
  `CHAT_MODEL_PRIMARY` and `CHAT_MODEL_FALLBACKS`; it falls back only before the first token.
- **Citations.** Only markers that appear in the answer and match a context item are kept.
  Each is then narrowed to the sentence of the cited passage that best matches the claim
  citing it (term overlap). For PDFs, the page becomes that sentence's page (from
  `page_starts`) and the quote becomes the sentence, so the viewer opens the right page and
  highlights the right line.
- The question, answer, citations, model, token counts and latency are saved, plus
  `usage_events` for chat and embedding calls.

## Testing

- `test_chunking.py`: slices, size limits, overlap, page spans, section breaks, transcript windows.
- `test_parsing.py`: PDF headings and pages, DOCX hierarchy and tables, Markdown, magic bytes,
  YouTube URLs, SSRF guard, HTML extraction.
- `test_rag_units.py`: RRF, keyword query, budget selection, merging, citation parsing and
  narrowing, prompt delimiting.
- `test_ingestion.py`: the full pipeline on a generated 50-page PDF with progress events, plus failures and duplicates.
- `test_chat_api.py`: streamed answers that cite the right page, "couldn't find", scope,
  regenerate, feedback, privacy, tenant isolation and rate limits.

Tests use `FakeEmbedder` (feature hashing of words) and `FakeChat` (answers with the
best-matching context sentence), so they're deterministic and need no API keys.
`LLM_FAKE=true` uses the same fakes in a running stack, as CI's end-to-end job does.
