import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useRef, useState } from "react";

type Field = {
  label: string;
  value?: string;
  optional?: boolean;
  multiline?: boolean;
  maxLength?: number;
};
type Options = {
  title: string;
  message?: string;
  action: string;
  danger?: boolean;
  fields?: Field[];
  optIn?: string;
};
type Pending = Options & {
  id: number;
  resolve: (values: string[] | null) => void;
};

export function useDialogs() {
  const [pending, setPending] = useState<Pending>();
  const active = useRef<Pending | null>(null);
  const sequence = useRef(0);
  useEffect(
    () => () => {
      active.current?.resolve(null);
      active.current = null;
    },
    [],
  );
  function request(options: Options) {
    return new Promise<string[] | null>((resolve) => {
      if (active.current) return resolve(null);
      const item = { ...options, id: ++sequence.current, resolve };
      active.current = item;
      setPending(item);
    });
  }
  async function ask(
    title: string,
    message: string,
    action: string,
    danger = false,
  ) {
    return !!(await request({ title, message, action, danger }));
  }
  async function nameInput(
    title: string,
    label: string,
    value = "",
    action = "Lưu",
  ) {
    const result = await request({
      title,
      action,
      fields: [{ label, value, maxLength: 120 }],
    });
    return result?.[0];
  }
  function finish(values: string[] | null) {
    if (!pending || active.current !== pending) return;
    active.current = null;
    setPending(undefined);
    pending.resolve(values);
  }
  const popup = pending && (
    <Dialog.Root
      key={pending.id}
      open
      onOpenChange={(open) => {
        if (!open) finish(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="shade decisionShade" />
        <Dialog.Popup className="modal decision" initialFocus={() => true}>
          <Dialog.Title>{pending.title}</Dialog.Title>
          {pending.message && (
            <Dialog.Description>{pending.message}</Dialog.Description>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              finish(form.getAll("field").map((v) => String(v).trim()));
            }}
          >
            {pending.fields?.map((field) => (
              <label key={field.label}>
                {field.label}
                {field.multiline ? (
                  <textarea
                    name="field"
                    rows={9}
                    defaultValue={field.value}
                    spellCheck={false}
                    required={!field.optional}
                  />
                ) : (
                  <input
                    name="field"
                    defaultValue={field.value}
                    maxLength={field.maxLength}
                    required={!field.optional}
                    pattern={field.optional ? undefined : ".*\\S.*"}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                )}
              </label>
            ))}
            {pending.optIn && (
              <label className="row">
                <input type="checkbox" name="field" value="enabled" />
                {pending.optIn}
              </label>
            )}
            <div className="row">
              <Dialog.Close type="button" className="outline">
                Hủy
              </Dialog.Close>
              <button
                type="submit"
                className={pending.danger ? "primary danger" : "primary"}
              >
                {pending.action}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
  return { request, ask, nameInput, popup };
}
