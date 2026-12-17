import { type DentView, Message, type Model } from "../model.ts";

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function renderSettingsView(h: DentView, model: Model) {
  const auth = model.authStatus;
  const enabled = auth?.passkeyAuthEnabled ?? false;
  const authenticated = auth?.authenticated ?? false;
  const passkeys = auth?.passkeys ?? [];
  const backups = model.backupStatus;

  return h.main.class("settings-grid").children(
    h.section.class("card").children(
      h.div.class("panel-head").children(
        h.h2.children("Passkey Login"),
        h.span
          .class("badge", enabled ? "badge-active" : undefined)
          .children(enabled ? "On" : "Off"),
      ),
      h.p.class("muted").children(
        "Passkey authentication is off by default for private Tailscale tailnets. Register a passkey before turning login gating on.",
      ),

      passkeys.length === 0
        ? h.p.class("muted").children("No passkeys registered yet.")
        : h.ul.class("passkey-list").children(
            ...passkeys.map((pk) =>
              h.li.class("tx-row").children(
                h.div.class("tx-info").children(
                  h.span.class("tx-merchant").children(pk.name),
                  h.span
                    .class("tx-date")
                    .children(`Registered ${pk.createdAt}`),
                ),
                h.span
                  .class("badge")
                  .children(
                    pk.lastUsedAt
                      ? `Last used ${pk.lastUsedAt}`
                      : "Never used",
                  ),
              ),
            ),
          ),

      h.form
        .class("stack-form")
        .on("submit", Message.ClickedRegisterPasskey())
        .children(
          h.h3.children("Register Passkey"),
          h.div.class("field").children(
            h.label.attr("for", "passkey-name").children("Passkey name"),
            h.input
              .attrs({
                id: "passkey-name",
                type: "text",
                placeholder: "e.g. MacBook Touch ID",
              })
              .value(model.passkeyName)
              .on("input", ({ value }) =>
                Message.UpdatedPasskeyName({ value }),
              ),
          ),
          h.div.class("row-actions").children(
            h.button
              .class("btn btn-primary")
              .attr("type", "submit")
              .disabled(model.busyPasskey)
              .children("Register Passkey"),
            h.button
              .class("btn btn-ghost")
              .attr("type", "button")
              .disabled(model.busyPasskey)
              .on("click", () =>
                Message.ClickedTogglePasskeyAuth({ enabled: !enabled }),
              )
              .children(
                enabled ? "Disable Passkey Login" : "Enable Passkey Login",
              ),
            enabled && authenticated
              ? h.button
                  .class("btn btn-ghost")
                  .attr("type", "button")
                  .disabled(model.busyPasskey)
                  .on("click", Message.ClickedLogout())
                  .children("Sign out")
              : "",
          ),
        ),
    ),

    h.section.class("card").children(
      h.div.class("panel-head").children(
        h.h2.children("Automated Backups"),
        backups
          ? h.span
              .class("badge")
              .children(`Keep ${backups.retentionCount}`)
          : "",
      ),
      backups === null
        ? h.p.class("muted").children("Loading backup status...")
        : h.div.class("backup-summary").children(
            h.div.class("meta-list").children(
              h.div.class("meta-row").children(
                h.span.class("muted").children("Directory"),
                h.code.children(backups.backupDir),
              ),
              h.div.class("meta-row").children(
                h.span.class("muted").children("Schedule"),
                h.span.children("Daily (every 24 hours)"),
              ),
              h.div.class("meta-row").children(
                h.span.class("muted").children("Last backup"),
                backups.lastBackup === null
                  ? h.span.class("muted").children("No backups run yet.")
                  : h.div.class("row-actions").children(
                      h.span
                        .class(
                          "badge",
                          backups.lastBackup.status === "ok"
                            ? "badge-active"
                            : undefined,
                        )
                        .children(backups.lastBackup.status.toUpperCase()),
                      h.code.children(backups.lastBackup.filename),
                      h.span
                        .class("muted")
                        .children(
                          `${formatByteSize(backups.lastBackup.sizeBytes)} at ${backups.lastBackup.createdAt}`,
                        ),
                    ),
              ),
            ),
            backups.lastBackup?.errorMessage
              ? h.p
                  .class("negative")
                  .children(backups.lastBackup.errorMessage)
              : "",
            h.div.class("row-actions").children(
              h.button
                .class("btn btn-primary")
                .attr("type", "button")
                .disabled(model.busyBackup)
                .on("click", Message.ClickedRunBackup())
                .children("Run Backup Now"),
            ),
          ),
    ),
  );
}

export function renderLoginView(h: DentView, model: Model) {
  return h.main.class("login-wrap").children(
    h.section.class("card login-card").children(
      h.h2.children("Sign in to dent"),
      h.p.class("muted").children(
        "Passkey login is enabled on this instance. Authenticate with your registered passkey to continue.",
      ),
      h.div.class("row-actions").children(
        h.button
          .class("btn btn-primary")
          .attr("type", "button")
          .disabled(model.busyPasskey)
          .on("click", Message.ClickedLoginWithPasskey())
          .children("Sign in with Passkey"),
      ),
    ),
  );
}
