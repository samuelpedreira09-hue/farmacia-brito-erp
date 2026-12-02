"use client";

import type { InviteUserInput, UpdateUserInput, UserRow } from "@/lib/contracts";
import { Drawer } from "@/components/drawer";
import { UserEditForm } from "./user-edit-form";
import { UserInviteForm } from "./user-invite-form";

export type UserDrawerState = { mode: "invite" } | { mode: "edit"; user: UserRow } | null;

export interface UserDrawerProps {
  state: UserDrawerState;
  onClose: () => void;
  onInvite: (values: InviteUserInput) => Promise<void>;
  onUpdate: (values: UpdateUserInput) => Promise<void>;
}

export function UserDrawer({ state, onClose, onInvite, onUpdate }: UserDrawerProps) {
  const open = state !== null;
  const editing = state?.mode === "edit" ? state.user : null;

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={editing ? editing.full_name : "Convidar usuário"}
      description={
        editing
          ? "Altere papel, situação, nome e CRF. O banco recusa deixar a farmácia sem gerente ativo."
          : "O convite chega por e-mail; a pessoa define a senha no primeiro acesso."
      }
      size="md"
    >
      {state?.mode === "invite" ? (
        <UserInviteForm onSubmit={onInvite} onCancel={onClose} />
      ) : editing ? (
        <UserEditForm key={editing.id} user={editing} onSubmit={onUpdate} onCancel={onClose} />
      ) : null}
    </Drawer>
  );
}
