import type { Html } from "effect/ui/html";
import type { ImportFormat } from "../../domain/schemas.ts";
import {
  type ImportAmountMode,
  Message,
  type Model,
  resolveImportAccountId,
} from "../model.ts";

function parseImportFormat(raw: string): ImportFormat {
  return raw === "ofx" ? "ofx" : "csv";
}

function parseImportAmountMode(raw: string): ImportAmountMode {
  return raw === "split" ? "split" : "signed";
}

function renderColumnSelect(
  h: Html.H<Message>,
  id: string,
  label: string,
  headers: ReadonlyArray<string>,
  value: string,
  onChange: (value: string) => Message,
  noneLabel?: string,
) {
  const options =
    noneLabel !== undefined
      ? [
          { value: "", label: noneLabel },
          ...headers.map((col) => ({ value: col, label: col })),
        ]
      : headers.map((col) => ({ value: col, label: col }));

  return h.div.class("field").children(
    h.label.attr("for", id).children(label),
    h.select
      .attrs({ id })
      .value(value)
      .on("change", ({ value: next }) => onChange(next))
      .children(
        ...options.map((opt) =>
          h.option
            .attr("value", opt.value)
            .selected(opt.value === value)
            .children(opt.label),
        ),
      ),
  );
}

export function renderImportView(h: Html.H<Message>, model: Model) {
  const resolvedAccountId = resolveImportAccountId(model);

  return h.div.class("import-layout").children(
    h.section.class("card").children(
      h.div.class("panel-head").children(
        h.h2.children("Import Statements"),
        model.importFileName !== null
          ? h.span.class("badge").children(model.importFileName)
          : "",
      ),

      model.accounts.length === 0
        ? h.p
            .class("muted")
            .children("Create an Account first before importing statements.")
        : h.form
            .class("stack-form import-form")
            .on("submit", Message.SubmittedImport())
            .children(
              h.div.class("field-row").children(
                h.div.class("field").children(
                  h.label.attr("for", "import-account").children("Target Account"),
                  h.select
                    .attrs({ id: "import-account" })
                    .value(resolvedAccountId)
                    .on("change", ({ value }) =>
                      Message.UpdatedImportAccountId({ value }),
                    )
                    .children(
                      ...model.accounts.map((acc) =>
                        h.option
                          .attr("value", acc.id)
                          .selected(acc.id === resolvedAccountId)
                          .children(acc.name),
                      ),
                    ),
                ),
                h.div.class("field").children(
                  h.label.attr("for", "import-format").children("File Format"),
                  h.select
                    .attrs({ id: "import-format" })
                    .value(model.importFormat)
                    .on("change", ({ value }) =>
                      Message.UpdatedImportFormat({
                        value: parseImportFormat(value),
                      }),
                    )
                    .children(
                      h.option
                        .attr("value", "csv")
                        .selected(model.importFormat === "csv")
                        .children("CSV"),
                      h.option
                        .attr("value", "ofx")
                        .selected(model.importFormat === "ofx")
                        .children("OFX / QFX"),
                    ),
                ),
              ),

              h.div.class("field").children(
                h.label
                  .attr("for", "import-file")
                  .children("Upload CSV or OFX/QFX file"),
                h.input
                  .attrs({
                    id: "import-file",
                    type: "file",
                    accept: ".csv,.ofx,.qfx,text/csv,application/x-ofx",
                  })
                  .on("change", ({ files }) =>
                    Message.SelectedImportFile({ files }),
                  ),
              ),

              h.div.class("field").children(
                h.label
                  .attr("for", "import-content")
                  .children("Or paste CSV / OFX content"),
                h.textarea
                  .attrs({
                    id: "import-content",
                    rows: "6",
                    placeholder:
                      model.importFormat === "csv"
                        ? "Date,Description,Amount\n2026-12-15,Trader Joe's,-42.50"
                        : "<OFX>...</OFX>",
                  })
                  .value(model.importContent)
                  .on("input", ({ value }) =>
                    Message.UpdatedImportContent({ value }),
                  ),
              ),

              model.importFormat === "csv" && model.importCsvHeaders.length > 0
                ? h.div.class("import-mapping").children(
                    h.h3.children("CSV Column Mapping"),
                    h.div.class("field-row").children(
                      renderColumnSelect(
                        h,
                        "map-date",
                        "Date column",
                        model.importCsvHeaders,
                        model.importDateColumn,
                        (value) => Message.UpdatedImportDateColumn({ value }),
                        "Select column...",
                      ),
                      renderColumnSelect(
                        h,
                        "map-merchant",
                        "Merchant column",
                        model.importCsvHeaders,
                        model.importMerchantColumn,
                        (value) =>
                          Message.UpdatedImportMerchantColumn({ value }),
                        "Select column...",
                      ),
                    ),
                    h.div.class("field-row").children(
                      h.div.class("field").children(
                        h.label
                          .attr("for", "map-amount-mode")
                          .children("Amount layout"),
                        h.select
                          .attrs({ id: "map-amount-mode" })
                          .value(model.importAmountMode)
                          .on("change", ({ value }) =>
                            Message.UpdatedImportAmountMode({
                              value: parseImportAmountMode(value),
                            }),
                          )
                          .children(
                            h.option
                              .attr("value", "signed")
                              .selected(model.importAmountMode === "signed")
                              .children("Single signed column"),
                            h.option
                              .attr("value", "split")
                              .selected(model.importAmountMode === "split")
                              .children("Split Debit / Credit columns"),
                          ),
                      ),
                      renderColumnSelect(
                        h,
                        "map-id",
                        "Transaction ID column (optional)",
                        model.importCsvHeaders,
                        model.importIdColumn,
                        (value) => Message.UpdatedImportIdColumn({ value }),
                        "None (use fingerprint)",
                      ),
                    ),
                    model.importAmountMode === "signed"
                      ? h.div.class("field-row").children(
                          renderColumnSelect(
                            h,
                            "map-amount",
                            "Amount column",
                            model.importCsvHeaders,
                            model.importAmountColumn,
                            (value) =>
                              Message.UpdatedImportAmountColumn({ value }),
                            "Select column...",
                          ),
                          h.div.class("field checkbox-field").children(
                            h.input
                              .attrs({
                                id: "map-invert-sign",
                                type: "checkbox",
                              })
                              .checked(model.importInvertSign)
                              .on("change", () =>
                                Message.ToggledImportInvertSign(),
                              ),
                            h.label
                              .attr("for", "map-invert-sign")
                              .children(
                                "Invert amount sign (e.g. credit card statements)",
                              ),
                          ),
                        )
                      : h.div.class("field-row").children(
                          renderColumnSelect(
                            h,
                            "map-debit",
                            "Debit column",
                            model.importCsvHeaders,
                            model.importDebitColumn,
                            (value) =>
                              Message.UpdatedImportDebitColumn({ value }),
                            "None",
                          ),
                          renderColumnSelect(
                            h,
                            "map-credit",
                            "Credit column",
                            model.importCsvHeaders,
                            model.importCreditColumn,
                            (value) =>
                              Message.UpdatedImportCreditColumn({ value }),
                            "None",
                          ),
                        ),
                    model.importCsvPreviewRows.length > 0
                      ? h.div.class("import-preview").children(
                          h.h3.children("CSV Preview"),
                          h.div.class("preview-scroll").children(
                            h.table.class("preview-table").children(
                              h.thead.children(
                                h.tr.children(
                                  ...model.importCsvHeaders.map((header) =>
                                    h.th.children(header),
                                  ),
                                ),
                              ),
                              h.tbody.children(
                                ...model.importCsvPreviewRows.map((row) =>
                                  h.tr.children(
                                    ...model.importCsvHeaders.map((_, idx) =>
                                      h.td.children(row[idx] ?? ""),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        )
                      : "",
                  )
                : "",

              h.div.class("row-actions").children(
                h.button
                  .class("btn btn-primary")
                  .attr("type", "submit")
                  .disabled(model.importing)
                  .children(
                    model.importing ? "Importing..." : "Import Transactions",
                  ),
                h.button
                  .class("btn btn-ghost")
                  .attr("type", "button")
                  .on("click", Message.ClearedImport())
                  .children("Clear"),
              ),
            ),
    ),

    model.importResult !== null
      ? h.section
          .class("card import-result")
          .attrs({ "aria-label": "Import summary" })
          .children(
            h.div.class("panel-head").children(h.h2.children("Import Results")),
            h.div.class("import-stats").children(
              h.span
                .class("badge badge-active")
                .children(`Added: ${model.importResult.addedCount}`),
              h.span
                .class("badge")
                .children(
                  `Skipped (duplicates): ${model.importResult.skippedCount}`,
                ),
              h.span
                .class(
                  "badge",
                  model.importResult.errorCount > 0 && "badge-error",
                )
                .children(`Errors: ${model.importResult.errorCount}`),
            ),
            model.importResult.errors.length > 0
              ? h.ul.class("import-error-list").children(
                  ...model.importResult.errors.map((err) =>
                    h.li.children(
                      err.rowNumber > 0
                        ? `Row ${err.rowNumber}: ${err.message}`
                        : err.message,
                    ),
                  ),
                )
              : "",
          )
      : "",
  );
}
