import { ArrowRight, Link2 } from "lucide-react";
import { api, useAction } from "../../data";
import { Modal, Spinner, Warning } from "../../components/ui";
import type { DialogProps } from "../source";

export function ConnectNotion({ close, refresh }: DialogProps) {
  const { busy, error, run } = useAction();
  return (
    <Modal title="Connect to Notion" close={close}>
      <div className="stack">
        <p>
          Authorize access in Notion, then choose the pages you want to study.
          Memoraize only reads your pages.
        </p>
        <p className="note">
          Notion may grant access to other pages in your workspace. Memoraize
          saves only the pages you choose to import.
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const { url } = await api<{ url: string }>(
                "/notion/connect",
                "POST",
              );
              window.location.assign(url);
            })
          }
        >
          {busy ? <Spinner /> : <Link2 size={18} />}Continue to Notion
          <ArrowRight size={17} />
        </button>
        <details>
          <summary>Use an internal integration</summary>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("token");
              void run(async () => {
                await api("/notion/token", "PUT", { value });
                refresh("Notion connected. Choose pages to import.");
              });
            }}
          >
            <p className="note">
              Share your pages with a read-only{" "}
              <a
                className="link"
                href="https://www.notion.so/my-integrations"
                target="_blank"
                rel="noreferrer"
              >
                internal integration
              </a>{" "}
              and paste the token below. The server encrypts the token before
              storing it.
            </p>
            <label>
              Integration token
              <input
                name="token"
                type="password"
                required
                autoComplete="off"
                maxLength={600}
              />
            </label>
            <button disabled={busy} className="secondary">
              Connect with token
            </button>
          </form>
        </details>
        <Warning message={error} />
      </div>
    </Modal>
  );
}
