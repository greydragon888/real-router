import { useRouter } from "@real-router/react";
import { useState } from "react";

import { saveUser } from "../data";

import type {
  User,
  UserFieldErrors,
  UserInput,
} from "../../../../../shared/api";
import type { JSX, SyntheticEvent } from "react";

const ROLES: readonly User["role"][] = ["admin", "editor", "viewer"];

type Status = "editing" | "saving" | "saved";

function toInput({ name, email, role }: User): UserInput {
  return { name, email, role };
}

function FieldError({
  id,
  error,
}: Readonly<{ id: string; error: string | undefined }>): JSX.Element | null {
  if (error === undefined) {
    return null;
  }

  return (
    <p id={id} style={{ color: "#c62828", fontSize: "13px", marginTop: "4px" }}>
      {error}
    </p>
  );
}

/**
 * Edits a user. The draft is the form's own state, and a save sends it: the
 * fields the API refuses show their errors, and a saved user replaces the
 * draft, since the API trims the name and lowercases the email.
 */
export function UserForm({ user }: Readonly<{ user: User }>): JSX.Element {
  const router = useRouter();
  const [draft, setDraft] = useState(() => toInput(user));
  const [errors, setErrors] = useState<UserFieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("editing");

  const edit = (change: Partial<UserInput>): void => {
    setDraft((current) => ({ ...current, ...change }));
    setStatus("editing");
  };

  const submit = async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault();
    setStatus("saving");
    setFailure(null);

    try {
      const result = await saveUser(router, user.id, draft);

      if (result.ok) {
        setDraft(toInput(result.user));
        setErrors({});
        setStatus("saved");
      } else {
        setErrors(result.errors);
        setStatus("editing");
      }
    } catch (error: unknown) {
      setFailure(error instanceof Error ? error.message : String(error));
      setStatus("editing");
    }
  };

  return (
    <form
      aria-label="Edit user"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      {/* Disabled while the save runs: the answer replaces the draft. */}
      <fieldset
        disabled={status === "saving"}
        style={{ border: "none", padding: 0, margin: 0 }}
      >
        <div className="form-group">
          <label htmlFor="user-name">Name</label>
          <input
            id="user-name"
            value={draft.name}
            aria-invalid={errors.name !== undefined}
            aria-describedby={errors.name ? "user-name-error" : undefined}
            onChange={(event) => {
              edit({ name: event.target.value });
            }}
          />
          <FieldError id="user-name-error" error={errors.name} />
        </div>
        <div className="form-group">
          <label htmlFor="user-email">Email</label>
          <input
            id="user-email"
            type="email"
            value={draft.email}
            aria-invalid={errors.email !== undefined}
            aria-describedby={errors.email ? "user-email-error" : undefined}
            onChange={(event) => {
              edit({ email: event.target.value });
            }}
          />
          <FieldError id="user-email-error" error={errors.email} />
        </div>
        <div className="form-group">
          <label htmlFor="user-role">Role</label>
          <select
            id="user-role"
            value={draft.role}
            onChange={(event) => {
              edit({ role: event.target.value as User["role"] });
            }}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="primary">
          {status === "saving" ? "Saving…" : "Save"}
        </button>
      </fieldset>
      <p role="status" style={{ marginTop: "8px", minHeight: "20px" }}>
        {status === "saved" ? "Saved." : ""}
      </p>
      {failure && <p role="alert">Could not save: {failure}</p>}
    </form>
  );
}
