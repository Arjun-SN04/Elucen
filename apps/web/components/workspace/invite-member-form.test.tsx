import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { InviteMemberForm } from "./invite-member-form";

describe("InviteMemberForm", () => {
  it("shows a validation error for an invalid email and doesn't submit", async () => {
    const onSubmit = vi.fn();
    render(<InviteMemberForm actorRole="admin" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));

    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits a normalized email with the default role", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<InviteMemberForm actorRole="owner" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Email"), "  Bob@Example.com ");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ email: "bob@example.com", role: "editor" }));
  });

  it("shows the server error message when submission fails", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("This person is already a member of the workspace."));
    render(<InviteMemberForm actorRole="admin" onSubmit={onSubmit} />);

    await userEvent.type(screen.getByLabelText("Email"), "bob@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));

    expect(await screen.findByText("This person is already a member of the workspace.")).toBeInTheDocument();
  });

  it("describes the selected role", () => {
    render(<InviteMemberForm actorRole="admin" onSubmit={vi.fn()} />);
    expect(screen.getByText("Add sources and edit pages.")).toBeInTheDocument();
  });
});
