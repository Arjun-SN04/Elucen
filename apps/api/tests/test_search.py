import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.events import MemoryEventBus
from app.core.jobs import RecordingJobQueue
from app.llm.services import AIServices
from tests.conftest import ALICE, BOB, FakeStorage, TokenFactory, create_workspace
from tests.helpers import make_pdf
from tests.test_pages import doc
from tests.test_sources_api import process, upload


async def test_search_groups_pages_sources_passages_and_chats(
    client: httpx.AsyncClient,
    tokens: TokenFactory,
    storage: FakeStorage,
    jobs: RecordingJobQueue,
    sessionmaker: async_sessionmaker[AsyncSession],
    ai: AIServices,
    events: MemoryEventBus,
) -> None:
    wid = await create_workspace(client, tokens, ALICE)
    h = tokens.headers(ALICE)
    await upload(client, tokens, storage, wid, make_pdf(pages=3), filename="field-guide.pdf")
    await process(sessionmaker, storage, ai, events, jobs)
    page = (await client.post(f"/workspaces/{wid}/pages", json={"title": "Pricing notes"}, headers=h)).json()
    await client.put(
        f"/workspaces/{wid}/pages/{page['id']}/content",
        json={"doc": doc("Annual plans get a discount of twenty percent for nonprofits.")},
        headers=h,
    )
    await client.post(f"/workspaces/{wid}/conversations", json={"title": "Pricing questions"}, headers=h)

    res = (await client.get(f"/workspaces/{wid}/search", params={"q": "pricing"}, headers=h)).json()
    assert [p["title"] for p in res["pages"]] == ["Pricing notes"]
    assert [c["title"] for c in res["conversations"]] == ["Pricing questions"]

    by_text = (await client.get(f"/workspaces/{wid}/search", params={"q": "nonprofits"}, headers=h)).json()
    assert by_text["pages"] and "nonprofits" in by_text["pages"][0]["snippet"]

    passages = (await client.get(f"/workspaces/{wid}/search", params={"q": "Marker002"}, headers=h)).json()
    assert passages["passages"] and passages["passages"][0]["source_title"].lower().startswith("field")
    assert "Marker002" in passages["passages"][0]["snippet"]

    sources = (await client.get(f"/workspaces/{wid}/search", params={"q": "field"}, headers=h)).json()
    assert [s["type"] for s in sources["sources"]] == ["pdf"]

    empty = (await client.get(f"/workspaces/{wid}/search", params={"q": " "}, headers=h)).json()
    assert empty == {"pages": [], "sources": [], "passages": [], "conversations": []}

    # Other people's chats and other workspaces stay private.
    other = await create_workspace(client, tokens, BOB)
    assert (
        await client.get(f"/workspaces/{other}/search", params={"q": "pricing"}, headers=h)
    ).status_code == 404
