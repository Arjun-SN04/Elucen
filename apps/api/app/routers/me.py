from fastapi import APIRouter

from app.core.deps import CurrentUser, SessionDep
from app.schemas.workspace import MeOut, UserOut
from app.services.users import ensure_default_workspace, sync_profile

router = APIRouter(tags=["me"])


@router.get("/me", operation_id="getMe")
async def get_me(user: CurrentUser, session: SessionDep) -> MeOut:
    """The current user. On first call, creates their personal workspace."""
    await sync_profile(session, user)
    default_workspace_id = await ensure_default_workspace(session, user)
    await session.commit()
    return MeOut(
        user=UserOut(id=user.id, email=user.email, name=user.name, image=user.image),
        default_workspace_id=default_workspace_id,
    )
