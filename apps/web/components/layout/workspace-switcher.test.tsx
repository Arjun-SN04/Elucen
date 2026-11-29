import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { SidebarProvider } from "@/components/ui/sidebar";
import type { Schemas } from "@/lib/api";

import { WorkspaceSwitcherView } from "./workspace-switcher";

function ws(id: string, name: string, role: Schemas["Role"] = "owner"): Schemas["WorkspaceOut"] {
  return {
    id,
    name,
    slug: `${name.toLowerCase()}-abc123`,
    icon: null,
    plan: "free",
    owner_id: "u1",
    created_at: "2026-01-01T00:00:00Z",
    role,
    web_search_available: false,
  };
}

const alpha = ws("1", "Alpha");
const beta = ws("2", "Beta", "viewer");

function renderSwitcher(props: Partial<Parameters<typeof WorkspaceSwitcherView>[0]> = {}) {
  const onSelect = vi.fn();
  const onCreate = vi.fn();
  render(
    <SidebarProvider>
      <WorkspaceSwitcherView
        current={alpha}
        workspaces={[alpha, beta]}
        onSelect={onSelect}
        onCreate={onCreate}
        {...props}
      />
    </SidebarProvider>,
  );
  return { onSelect, onCreate };
}

describe("WorkspaceSwitcherView", () => {
  it("shows the current workspace and role", () => {
    renderSwitcher();
    const trigger = screen.getByRole("button", { name: /Current workspace: Alpha/ });
    expect(trigger).toHaveTextContent("Alpha");
    expect(trigger).toHaveTextContent("Owner");
  });

  it("lists workspaces, marks the current one and selects another", async () => {
    const { onSelect } = renderSwitcher();
    await userEvent.click(screen.getByRole("button", { name: /Current workspace/ }));

    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent?.trim())).toEqual(["AAlpha", "BBeta", "Create workspace"]);
    expect(screen.getByLabelText("Current workspace")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitem", { name: /Beta/ }));
    expect(onSelect).toHaveBeenCalledWith("2");
  });

  it("opens the create dialog", async () => {
    const { onCreate } = renderSwitcher();
    await userEvent.click(screen.getByRole("button", { name: /Current workspace/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Create workspace/ }));
    expect(onCreate).toHaveBeenCalled();
  });

  it("shows skeletons while loading", async () => {
    renderSwitcher({ workspaces: undefined });
    await userEvent.click(screen.getByRole("button", { name: /Current workspace/ }));
    expect(await screen.findAllByRole("menuitem")).toHaveLength(1);
  });
});
