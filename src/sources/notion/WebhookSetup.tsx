import { useState } from "react";
import { api, useAction } from "../../data";
import { Modal, Warning } from "../../components/ui";

export function WebhookSetup({ close }: { close: () => void }) {
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const [configured, setConfigured] = useState(false);
  const { run, busy, error } = useAction();
  return (
    <Modal title="Change notifications" close={close}>
      <div className="stack">
        <p>
          If you manage a Notion integration, you can enable notifications to
          flag changed pages for the next sync. You can also sync manually.
        </p>
        {!url && !configured && (
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api<{ url: string; configured?: boolean }>(
                  "/notion/webhook/setup",
                  "POST",
                );
                if (result.configured) setConfigured(true);
                else setUrl(result.url);
              })
            }
          >
            Start verification
          </button>
        )}
        {configured && !code && (
          <p className="valid">The server already has a verification key.</p>
        )}
        {url && !code && (
          <>
            <p className="note">
              Within 15 minutes, open the Webhooks tab of your{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                Notion integration
              </a>{" "}
              and subscribe to page events. Use this URL and keep this window
              open.
            </p>
            <label>
              Webhook URL
              <textarea
                readOnly
                value={url}
                rows={3}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ code: string }>(
                    "/notion/webhook/verify",
                    "POST",
                  );
                  setCode(result.code);
                })
              }
            >
              Get verification code
            </button>
          </>
        )}
        {code && (
          <>
            <p>
              Paste the code into Notion’s verification field before closing
              this window. The code appears only once. Keep it private.
            </p>
            <label>
              Verification code
              <input
                type="password"
                readOnly
                value={code}
                autoComplete="off"
                onFocus={(e) => e.target.select()}
              />
            </label>
            <button
              className="secondary"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(code);
                  setConfigured(true);
                })
              }
            >
              {configured ? "Copied" : "Copy code"}
            </button>
          </>
        )}
        <Warning message={error} />
      </div>
    </Modal>
  );
}
