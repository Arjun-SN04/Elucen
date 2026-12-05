"use client";

import { createContext, useContext, useMemo } from "react";

import { optionsOf, useDatabaseMutations, type Database, type DbProperty } from "@/hooks/use-databases";
import { useMembers } from "@/hooks/use-workspaces";
import { COLOR_NAMES } from "@/lib/db-format";

export interface Person {
  id: string;
  name: string;
  image: string | null;
}

export interface DatabaseContextValue {
  workspaceId: string;
  db: Database;
  editable: boolean;
  people: Map<string, Person>;
  /** Titles of pages that relation cells link to. */
  pages: Record<string, { id: string; title: string; icon: string | null }>;
  mutations: ReturnType<typeof useDatabaseMutations>;
  setValue: (rowId: string, propertyId: string, value: unknown) => void;
  setTitle: (rowId: string, title: string) => void;
  /** Adds an option to a select property and returns its id. */
  addOption: (prop: DbProperty, name: string) => Promise<string>;
}

const Ctx = createContext<DatabaseContextValue | null>(null);

export function useDb(): DatabaseContextValue {
  const value = useContext(Ctx);
  if (!value) throw new Error("useDb must be used inside a DatabaseProvider");
  return value;
}

function newOptionId(): string {
  return Math.random().toString(16).slice(2, 10);
}

export function DatabaseProvider({
  workspaceId,
  db,
  editable,
  pages,
  children,
}: {
  workspaceId: string;
  db: Database;
  editable: boolean;
  pages: DatabaseContextValue["pages"];
  children: React.ReactNode;
}) {
  const mutations = useDatabaseMutations(workspaceId, db.page.id);
  const members = useMembers(workspaceId);
  const people = useMemo(() => {
    const map = new Map<string, Person>();
    for (const page of members.data?.pages ?? []) {
      for (const m of page.items) map.set(m.user_id, { id: m.user_id, name: m.name || m.email, image: m.image });
    }
    return map;
  }, [members.data]);

  const value: DatabaseContextValue = {
    workspaceId,
    db,
    editable,
    people,
    pages,
    mutations,
    setValue: (rowId, propertyId, v) => mutations.updateRow.mutate({ id: rowId, values: { [propertyId]: v } }),
    setTitle: (rowId, title) => mutations.updateRow.mutate({ id: rowId, title }),
    addOption: async (prop, name) => {
      const options = optionsOf(prop);
      const id = newOptionId();
      await mutations.updateProperty.mutateAsync({
        id: prop.id,
        config: { options: [...options, { id, name, color: COLOR_NAMES[options.length % COLOR_NAMES.length]! }] },
      });
      return id;
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
