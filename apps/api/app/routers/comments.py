import html
import uuid
from urllib.parse import quote

from fastapi import APIRouter, BackgroundTasks, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.deps import EmailSenderDep, SessionDep, SettingsDep, ViewerCtx, WorkspaceContext
from app.core.email import EmailSender, OutgoingEmail
from app.db.models import Comment, Notification, Page, UserProfile
from app.schemas.comment import CommentCreate, CommentOut, CommentResolve, CommentUpdate
from app.services import comments as svc
from app.services import notifications
from app.services import pages as pages_svc
from app.services.comments import CommentView
from app.services.users import sync_profile

router = APIRouter(prefix="/workspaces/{workspace_id}/pages/{page_id}/comments", tags=["comments"])

_BOX = "font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px"
_QUOTE = "margin:12px 0;padding:8px 12px;border-left:3px solid #ddd;color:#444"
_BUTTON = (
    "display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none"
)


async def _mention_emails(
    session: AsyncSession,
    created: list[Notification],
    *,
    ctx: WorkspaceContext,
    page: Page,
    comment: Comment,
    settings: Settings,
) -> list[OutgoingEmail]:
    """An email for each person mentioned (other notifications stay in the app)."""
    ids = [n.user_id for n in created if n.kind == "mention"]
    if not ids:
        return []
    profiles = (await session.scalars(select(UserProfile).where(UserProfile.id.in_(ids)))).all()
    who = ctx.user.name or ctx.user.email
    title = page.title or "Untitled"
    thread = quote(str(comment.parent_id or comment.id))
    origin = settings.web_origin.rstrip("/")
    url = f"{origin}/w/{page.workspace_id}/pages/{page.id}?comment={thread}"
    excerpt = comment.body[:1000]
    text = f'{who} mentioned you in a comment on "{title}":\n\n{excerpt}\n\nOpen it: {url}'
    e_who, e_title, e_url = html.escape(who), html.escape(title), html.escape(url)
    body = (
        f'<div style="{_BOX}">'
        f"<p><strong>{e_who}</strong> mentioned you in a comment on <strong>{e_title}</strong>:</p>"
        f'<blockquote style="{_QUOTE}">{html.escape(excerpt)}</blockquote>'
        f'<p><a href="{e_url}" style="{_BUTTON}">Open the comment</a></p></div>'
    )
    subject = f"{who} mentioned you on {title}"
    return [OutgoingEmail(to=p.email, subject=subject, text=text, html=body) for p in profiles if p.email]


def _send_all(background: BackgroundTasks, sender: EmailSender, emails: list[OutgoingEmail]) -> None:
    for email in emails:
        background.add_task(sender.send, email)


@router.get("", operation_id="listComments")
async def list_comments(page_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep) -> list[CommentOut]:
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    return [CommentOut.build(v) for v in await svc.list_comments(session, page)]


@router.post("", status_code=status.HTTP_201_CREATED, operation_id="createComment")
async def create_comment(
    page_id: uuid.UUID,
    body: CommentCreate,
    ctx: ViewerCtx,
    session: SessionDep,
    settings: SettingsDep,
    email_sender: EmailSenderDep,
    background: BackgroundTasks,
) -> CommentOut:
    """Start a thread (on selected text with `anchor`, or on the page) or reply with `parent_id`.
    Viewers can comment too, but only editors can anchor comments to text."""
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    await sync_profile(session, ctx.user)
    comment = await svc.create_comment(
        session,
        page,
        author_id=ctx.user.id,
        role=ctx.role,
        body=body.body,
        parent_id=body.parent_id,
        anchor=body.anchor,
        quote=body.quote,
        mentions=body.mentions,
    )
    created = await notifications.notify_comment(session, page, comment)
    emails = await _mention_emails(session, created, ctx=ctx, page=page, comment=comment, settings=settings)
    author = await session.get(UserProfile, ctx.user.id)
    await session.commit()
    _send_all(background, email_sender, emails)
    return CommentOut.build(CommentView(comment, author))


@router.patch("/{comment_id}", operation_id="updateComment")
async def update_comment(
    page_id: uuid.UUID,
    comment_id: uuid.UUID,
    body: CommentUpdate,
    ctx: ViewerCtx,
    session: SessionDep,
    settings: SettingsDep,
    email_sender: EmailSenderDep,
    background: BackgroundTasks,
) -> CommentOut:
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    comment = await svc.get_comment(session, page, comment_id)
    comment, newly = await svc.edit_comment(session, page, comment, ctx.user.id, body.body, body.mentions)
    created = await notifications.notify_comment(session, page, comment, mentioned=newly)
    emails = await _mention_emails(session, created, ctx=ctx, page=page, comment=comment, settings=settings)
    author = await session.get(UserProfile, ctx.user.id)
    await session.commit()
    _send_all(background, email_sender, emails)
    return CommentOut.build(CommentView(comment, author))


@router.delete("/{comment_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="deleteComment")
async def delete_comment(
    page_id: uuid.UUID, comment_id: uuid.UUID, ctx: ViewerCtx, session: SessionDep
) -> None:
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id, archived=True)
    comment = await svc.get_comment(session, page, comment_id)
    await svc.delete_comment(session, comment, ctx.user.id, ctx.role)
    await session.commit()


@router.post("/{comment_id}/resolve", operation_id="resolveComment")
async def resolve_comment(
    page_id: uuid.UUID, comment_id: uuid.UUID, body: CommentResolve, ctx: ViewerCtx, session: SessionDep
) -> CommentOut:
    """Resolve (or reopen) a thread."""
    page = await pages_svc.get_page(session, ctx.workspace.id, page_id, viewer_id=ctx.user.id)
    comment = await svc.get_comment(session, page, comment_id)
    await svc.set_resolved(session, comment, ctx.user.id, body.resolved)
    author = await session.get(UserProfile, comment.author_id)
    await session.commit()
    return CommentOut.build(CommentView(comment, author))
