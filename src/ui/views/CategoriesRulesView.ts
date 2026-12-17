import type { Html } from "effect/ui/html";
import { Message, type Model } from "../model.ts";

export function renderCategoriesRulesView(h: Html.H<Message>, model: Model) {
  const activeCategories = model.categories.filter(
    (c) => c.archivedAt === null,
  );
  const visibleCategories = model.showArchivedCategories
    ? model.categories
    : activeCategories;
  const categoryById = new Map(model.categories.map((c) => [c.id, c]));

  return h.div.class("dent-grid").children(
    // Left column: Categories
    h.section.class("card").children(
      h.div.class("panel-head").children(h.h2.children("Categories")),

      h.div.class("checkbox-field inline-toggle").children(
        h.input
          .attrs({ id: "show-archived-categories", type: "checkbox" })
          .checked(model.showArchivedCategories)
          .on("change", Message.ToggledShowArchivedCategories()),
        h.label
          .attr("for", "show-archived-categories")
          .children("Show archived Categories"),
      ),

      model.loadingCategories
        ? h.p.class("muted").children("Loading categories...")
        : visibleCategories.length === 0
          ? h.p.class("muted").children("No active Categories yet.")
          : h.ul.class("account-list").children(
              ...visibleCategories.map((cat) => {
                const isEditing = model.editingCategoryId === cat.id;
                const isArchived = cat.archivedAt !== null;

                if (isEditing) {
                  return h.li.class("account-card editing").children(
                    h.form
                      .class("stack-form")
                      .on("submit", Message.SubmittedEditCategory())
                      .children(
                        h.div.class("field").children(
                          h.label
                            .attr("for", `edit-cat-${cat.id}`)
                            .children("Edit Category name"),
                          h.input
                            .attrs({
                              id: `edit-cat-${cat.id}`,
                              type: "text",
                            })
                            .value(model.editCategoryName)
                            .on("input", ({ value }) =>
                              Message.UpdatedEditCategoryName({ value }),
                            ),
                        ),
                        h.div.class("row-actions").children(
                          h.button
                            .class("btn btn-primary btn-sm")
                            .attr("type", "submit")
                            .children("Save"),
                          h.button
                            .class("btn btn-ghost btn-sm")
                            .attr("type", "button")
                            .on("click", Message.CancelledEditCategory())
                            .children("Cancel"),
                        ),
                      ),
                  );
                }

                return h.li.class("account-card category-row").children(
                  h.div.class("category-meta").children(
                    h.span.class("account-name").children(cat.name),
                    isArchived
                      ? h.span.class("badge").children("Archived")
                      : "",
                  ),
                  h.div.class("row-actions").children(
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `Rename ${cat.name}`,
                      })
                      .on("click", () =>
                        Message.StartedEditCategory({ category: cat }),
                      )
                      .children("Rename"),
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `${isArchived ? "Unarchive" : "Archive"} ${cat.name}`,
                      })
                      .on("click", () =>
                        Message.ToggledArchiveCategory({ category: cat }),
                      )
                      .children(isArchived ? "Unarchive" : "Archive"),
                  ),
                );
              }),
            ),

      h.form
        .class("stack-form")
        .on("submit", Message.SubmittedNewCategory())
        .children(
          h.h3.children("Add Category"),
          h.div.class("field").children(
            h.label.attr("for", "new-category-name").children("Category name"),
            h.input
              .attrs({
                id: "new-category-name",
                type: "text",
                placeholder: "e.g. Groceries",
              })
              .value(model.newCategoryName)
              .on("input", ({ value }) =>
                Message.UpdatedNewCategoryName({ value }),
              ),
          ),
          h.button
            .class("btn btn-primary")
            .attr("type", "submit")
            .children("Add Category"),
        ),
    ),

    // Right column: Merchant Rules
    h.section.class("card").children(
      h.div.class("panel-head").children(
        h.h2.children("Merchant Rules"),
        h.button
          .class("btn btn-primary btn-sm")
          .attr("type", "button")
          .on("click", Message.ClickedApplyRules())
          .children("Apply Rules"),
      ),

      h.form
        .class("stack-form add-tx-form")
        .on("submit", Message.SubmittedNewRule())
        .children(
          h.h3.children("Add Rule"),
          h.div.class("field-row").children(
            h.div.class("field").children(
              h.label
                .attr("for", "new-rule-pattern")
                .children("Merchant pattern"),
              h.input
                .attrs({
                  id: "new-rule-pattern",
                  type: "text",
                  placeholder: "e.g. trader joe",
                })
                .value(model.newRulePattern)
                .on("input", ({ value }) =>
                  Message.UpdatedNewRulePattern({ value }),
                ),
            ),
            h.div.class("field").children(
              h.label
                .attr("for", "new-rule-category")
                .children("Rule Category"),
              h.select
                .attrs({ id: "new-rule-category" })
                .value(model.newRuleCategoryId)
                .on("change", ({ value }) =>
                  Message.UpdatedNewRuleCategoryId({ value }),
                )
                .children(
                  activeCategories.length === 0
                    ? h.option
                        .attr("value", "")
                        .selected(true)
                        .children("Create a Category first")
                    : "",
                  ...activeCategories.map((cat) =>
                    h.option
                      .attr("value", cat.id)
                      .selected(cat.id === model.newRuleCategoryId)
                      .children(cat.name),
                  ),
                ),
            ),
          ),
          h.button
            .class("btn btn-primary")
            .attr("type", "submit")
            .children("Add Rule"),
        ),

      model.loadingRules
        ? h.p.class("muted").children("Loading rules...")
        : model.rules.length === 0
          ? h.p.class("muted").children(
              "No merchant rules yet. Add one above to auto-categorize incoming Transactions.",
            )
          : h.ul.class("tx-list").children(
              ...model.rules.map((rule, index) => {
                const isEditing = model.editingRuleId === rule.id;
                const cat = categoryById.get(rule.categoryId);
                const catLabel = cat
                  ? cat.archivedAt !== null
                    ? `${cat.name} (Archived)`
                    : cat.name
                  : "Unknown Category";

                if (isEditing) {
                  return h.li.class("account-card editing").children(
                    h.form
                      .class("stack-form")
                      .on("submit", Message.SubmittedEditRule())
                      .children(
                        h.div.class("field-row").children(
                          h.div.class("field").children(
                            h.label
                              .attr("for", `edit-rule-pattern-${rule.id}`)
                              .children("Edit rule pattern"),
                            h.input
                              .attrs({
                                id: `edit-rule-pattern-${rule.id}`,
                                type: "text",
                              })
                              .value(model.editRulePattern)
                              .on("input", ({ value }) =>
                                Message.UpdatedEditRulePattern({ value }),
                              ),
                          ),
                          h.div.class("field").children(
                            h.label
                              .attr("for", `edit-rule-cat-${rule.id}`)
                              .children("Edit rule Category"),
                            h.select
                              .attrs({ id: `edit-rule-cat-${rule.id}` })
                              .value(model.editRuleCategoryId)
                              .on("change", ({ value }) =>
                                Message.UpdatedEditRuleCategoryId({ value }),
                              )
                              .children(
                                ...activeCategories.map((c) =>
                                  h.option
                                    .attr("value", c.id)
                                    .selected(c.id === model.editRuleCategoryId)
                                    .children(c.name),
                                ),
                              ),
                          ),
                        ),
                        h.div.class("row-actions").children(
                          h.button
                            .class("btn btn-primary btn-sm")
                            .attr("type", "submit")
                            .children("Save rule"),
                          h.button
                            .class("btn btn-ghost btn-sm")
                            .attr("type", "button")
                            .on("click", Message.CancelledEditRule())
                            .children("Cancel"),
                        ),
                      ),
                  );
                }

                return h.li.class("tx-row rule-row").children(
                  h.div.class("tx-info").children(
                    h.div.class("tx-title-line").children(
                      h.span
                        .class("badge")
                        .children(`#${index + 1}`),
                      h.span.class("tx-merchant").children(rule.pattern),
                      h.span.class("badge").children(catLabel),
                    ),
                  ),
                  h.div.class("row-actions").children(
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `Move up ${rule.pattern}`,
                        ...(index === 0 ? { disabled: "" } : {}),
                      })
                      .on("click", () =>
                        Message.MovedRule({ ruleId: rule.id, direction: "up" }),
                      )
                      .children("Up"),
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `Move down ${rule.pattern}`,
                        ...(index === model.rules.length - 1
                          ? { disabled: "" }
                          : {}),
                      })
                      .on("click", () =>
                        Message.MovedRule({
                          ruleId: rule.id,
                          direction: "down",
                        }),
                      )
                      .children("Down"),
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `Edit rule ${rule.pattern}`,
                      })
                      .on("click", () => Message.StartedEditRule({ rule }))
                      .children("Edit"),
                    h.button
                      .class("btn btn-ghost btn-sm")
                      .attrs({
                        type: "button",
                        "aria-label": `Delete rule ${rule.pattern}`,
                      })
                      .on("click", () =>
                        Message.ClickedDeleteRule({ ruleId: rule.id }),
                      )
                      .children("Delete"),
                  ),
                );
              }),
            ),
    ),
  );
}
