import httpx

from tests.conftest import ALICE, TokenFactory, create_workspace


async def test_me_creates_personal_workspace_once(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    first = await client.get("/me", headers=tokens.headers(ALICE))
    second = await client.get("/me", headers=tokens.headers(ALICE))
    assert first.status_code == second.status_code == 200
    ws_id = first.json()["default_workspace_id"]
    assert second.json()["default_workspace_id"] == ws_id

    listed = await client.get("/workspaces", headers=tokens.headers(ALICE))
    items = listed.json()["items"]
    assert [w["id"] for w in items] == [ws_id]
    assert items[0]["role"] == "owner"
    assert items[0]["name"] == "Alice's workspace"


async def test_create_get_update_delete(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    h = tokens.headers(ALICE)
    created = await client.post("/workspaces", json={"name": "  Research Lab ", "icon": "🔬"}, headers=h)
    assert created.status_code == 201
    ws = created.json()
    assert ws["name"] == "Research Lab"
    assert ws["slug"].startswith("research-lab-")
    assert ws["plan"] == "free"
    assert ws["role"] == "owner"

    got = await client.get(f"/workspaces/{ws['id']}", headers=h)
    assert got.json()["id"] == ws["id"]

    patched = await client.patch(
        f"/workspaces/{ws['id']}", json={"name": "Lab", "slug": "the-lab", "icon": None}, headers=h
    )
    assert patched.status_code == 200
    assert patched.json()["name"] == "Lab"
    assert patched.json()["slug"] == "the-lab"
    assert patched.json()["icon"] is None

    deleted = await client.delete(f"/workspaces/{ws['id']}", headers=h)
    assert deleted.status_code == 204
    assert (await client.get(f"/workspaces/{ws['id']}", headers=h)).status_code == 404


async def test_slug_conflict(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    a = await create_workspace(client, tokens, ALICE, "A")
    b = await create_workspace(client, tokens, ALICE, "B")
    h = tokens.headers(ALICE)
    assert (await client.patch(f"/workspaces/{a}", json={"slug": "taken"}, headers=h)).status_code == 200
    resp = await client.patch(f"/workspaces/{b}", json={"slug": "taken"}, headers=h)
    assert resp.status_code == 409
    assert resp.json()["error"]["code"] == "slug_taken"


async def test_validation_error_shape(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.post("/workspaces", json={"name": ""}, headers=tokens.headers(ALICE))
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "validation_error"
    assert resp.json()["error"]["details"]["errors"]


async def test_list_pagination(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    ids = [await create_workspace(client, tokens, ALICE, f"W{i}") for i in range(5)]
    h = tokens.headers(ALICE)
    seen: list[str] = []
    cursor = None
    while True:
        params = {"limit": 2, **({"cursor": cursor} if cursor else {})}
        page = (await client.get("/workspaces", params=params, headers=h)).json()
        seen += [w["id"] for w in page["items"]]
        cursor = page["next_cursor"]
        if cursor is None:
            break
    assert seen == ids


async def test_invalid_cursor(client: httpx.AsyncClient, tokens: TokenFactory) -> None:
    resp = await client.get("/workspaces", params={"cursor": "!!!"}, headers=tokens.headers(ALICE))
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "invalid_cursor"
